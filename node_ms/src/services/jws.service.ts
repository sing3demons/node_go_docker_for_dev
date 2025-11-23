import fs from "fs";
import path from "path";
import crypto from "crypto";
import { SignJWT, exportJWK, jwtVerify, type JWTPayload } from "jose";
import type { ISigningKeyRepository, SigningKeyOidc } from "../users/repository/signing-key.repository.js";
import type { ICacheProvider } from "./cache.interface.js";
import { MemoryCacheProvider } from "./memory-cache.provider.js";

export class JwsService {
    private keyFilePath = {
        private: path.resolve("./keys/private.pem"),
        public: path.resolve("./keys/public.pem")
    };
    private rotationThresholdMs = 24 * 60 * 60 * 1000; // 1 วัน
    private keyExpiryMs = 30 * 24 * 60 * 60 * 1000; // 30 วัน
    private cleanupRetentionMs = 7 * 24 * 60 * 60 * 1000; // 7 วัน

    // Cache configuration
    private readonly cacheTTL = 5 * 60 * 1000; // Cache 5 นาที
    private readonly jwksCacheTTL = 10 * 60 * 1000; // Cache JWKS 10 นาที
    private readonly CACHE_KEY_CURRENT = 'jws:current_key';
    private readonly CACHE_KEY_JWKS = 'jws:jwks';

    constructor(
        private readonly repository: ISigningKeyRepository,
        private readonly cacheProvider: ICacheProvider = new MemoryCacheProvider()
    ) { }

    // ======================
    // Instance methods
    // ======================

    private async createSigningKeyObject(privateKeyPem: string, publicKeyPem: string): Promise<SigningKeyOidc> {
        const kid = JwsService.computeKidStatic(publicKeyPem);
        const jwk = await JwsService.createJWKStatic(publicKeyPem);

        const now = new Date();
        const expiresAt = new Date(now.getTime() + this.keyExpiryMs);

        return {
            kid,
            algorithm: "RS256",
            privateKeyPem,
            publicKeyPem,
            jwk,
            createdAt: now,
            updatedAt: now,
            expiresAt,
            active: true
        };
    }

    private async createKeyFromFiles(): Promise<SigningKeyOidc> {
        const privateKeyPem = fs.readFileSync(this.keyFilePath.private, "utf-8");
        const publicKeyPem = fs.readFileSync(this.keyFilePath.public, "utf-8");
        return this.createSigningKeyObject(privateKeyPem, publicKeyPem);
    }

    private async createKey(): Promise<SigningKeyOidc> {
        let key: SigningKeyOidc;
        if (fs.existsSync(this.keyFilePath.private) && fs.existsSync(this.keyFilePath.public)) {
            key = await this.createKeyFromFiles();
        } else {
            const keys = await JwsService.generateKeyPairStatic();
            fs.writeFileSync(this.keyFilePath.private, keys.privateKeyPem, { mode: 0o600 });
            fs.writeFileSync(this.keyFilePath.public, keys.publicKeyPem, { mode: 0o644 });
            key = await this.createSigningKeyObject(keys.privateKeyPem, keys.publicKeyPem);
        }

        return await this.repository.insertKey(key);
    }

    private needsRotation(key: SigningKeyOidc): boolean {
        if (!key.expiresAt) return false;
        const now = new Date();
        return key.expiresAt.getTime() - now.getTime() < this.rotationThresholdMs;
    }

    public async getCurrentKey(): Promise<SigningKeyOidc> {
        // ตรวจสอบ cache ก่อน
        const cachedKey = await this.cacheProvider.get<SigningKeyOidc>(this.CACHE_KEY_CURRENT);

        if (cachedKey) {
            // ตรวจสอบว่า key ใน cache ยังไม่ต้อง rotate
            if (!this.needsRotation(cachedKey)) {
                return cachedKey;
            }
            // ถ้าต้อง rotate ให้ clear cache
            await this.cacheProvider.delete(this.CACHE_KEY_CURRENT);
        }

        let key = await this.repository.findActiveKey();

        if (!key) {
            key = await this.createKey();
            await this.cacheProvider.set(this.CACHE_KEY_CURRENT, key, this.cacheTTL);
            return key;
        } else if (this.needsRotation(key)) {
            // Deactivate old key (MongoDB always provides _id after insert)
            await this.repository.deactivateKey(key._id!);

            // Generate new key
            key = await this.createKey();
            await this.cacheProvider.set(this.CACHE_KEY_CURRENT, key, this.cacheTTL);
            return key;
        }

        await this.cacheProvider.set(this.CACHE_KEY_CURRENT, key, this.cacheTTL);
        return key as SigningKeyOidc;
    }

    public async sign(payload: Record<string, any>, expiresIn = "1h"): Promise<string> {
        const key = await this.getCurrentKey();
        const privateKeyObject = crypto.createPrivateKey(key.privateKeyPem);

        return new SignJWT(payload)
            .setProtectedHeader({ alg: "RS256", kid: key.kid })
            .setIssuedAt()
            .setExpirationTime(expiresIn)
            .sign(privateKeyObject);
    }

    public async verify(token: string): Promise<JWTPayload | null> {
        try {
            const key = await this.getCurrentKey();
            const publicKeyObject = crypto.createPublicKey(key.publicKeyPem);
            const { payload } = await jwtVerify(token, publicKeyObject, {
                algorithms: ["RS256"],
            });
            return payload;
        } catch (error) {
            console.error("JwsService.verify error:", error);
            return null;
        }
    }

    public async getJWKS(): Promise<{ keys: any[] }> {
        // ตรวจสอบ JWKS cache
        const cachedJWKS = await this.cacheProvider.get<{ keys: any[] }>(this.CACHE_KEY_JWKS);

        if (cachedJWKS) {
            return cachedJWKS;
        }

        const keys = await this.repository.findActiveKeys();
        const jwks = { keys: keys.map(k => k.jwk) };

        // เก็บลง cache
        await this.cacheProvider.set(this.CACHE_KEY_JWKS, jwks, this.jwksCacheTTL);

        return jwks;
    }

    public async clearJWKSCache(): Promise<void> {
        await this.cacheProvider.delete(this.CACHE_KEY_JWKS);
    }

    public async clearAllCache(): Promise<void> {
        await this.cacheProvider.delete(this.CACHE_KEY_CURRENT);
        await this.cacheProvider.delete(this.CACHE_KEY_JWKS);
    }

    public async cleanupOldKeys(): Promise<number> {
        const now = new Date();
        const cutoff = new Date(now.getTime() - this.cleanupRetentionMs);

        const deletedCount = await this.repository.deleteOldKeys(cutoff);

        console.log(`Cleanup old keys: deleted ${deletedCount} keys`);
        return deletedCount;
    }

    // ======================
    // Static methods
    // ======================

    static async generateKeyPairStatic(): Promise<{ privateKeyPem: string; publicKeyPem: string }> {
        return new Promise((resolve, reject) => {
            crypto.generateKeyPair(
                "rsa",
                {
                    modulusLength: 2048,
                    publicKeyEncoding: { type: "spki", format: "pem" },
                    privateKeyEncoding: { type: "pkcs8", format: "pem" }
                },
                (err, publicKey, privateKey) => {
                    if (err) return reject(err);
                    resolve({ privateKeyPem: privateKey, publicKeyPem: publicKey });
                }
            );
        });
    }

    static computeKidStatic(publicKeyPem: string): string {
        return crypto.createHash("sha256").update(publicKeyPem).digest("hex");
    }

    static async createJWKStatic(publicKeyPem: string): Promise<any> {
        const kid = this.computeKidStatic(publicKeyPem);
        const jwk = await exportJWK(crypto.createPublicKey(publicKeyPem));
        jwk.kid = kid;
        jwk.use = "sig";
        jwk.alg = "RS256";
        return jwk;
    }
}
