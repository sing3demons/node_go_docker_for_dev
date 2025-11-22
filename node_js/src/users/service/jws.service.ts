import fs from "fs";
import path from "path";
import crypto from "crypto";
import { SignJWT, exportJWK } from "jose";
import type { ISigningKeyRepository, SigningKeyOidc } from "../repository/signing-key.repository.js";

export class JwsService {
    private keyFilePath = {
        private: path.resolve("./private.pem"),
        public: path.resolve("./public.pem")
    };
    private rotationThresholdMs = 24 * 60 * 60 * 1000; // 1 วัน
    private keyExpiryMs = 30 * 24 * 60 * 60 * 1000; // 30 วัน
    private cleanupRetentionMs = 7 * 24 * 60 * 60 * 1000; // 7 วัน
    
    // Cache สำหรับเก็บ current key
    private currentKeyCache: SigningKeyOidc | null = null;
    private cacheExpiryTime: number | null = null;
    private readonly cacheTTL = 5 * 60 * 1000; // Cache 5 นาที

    constructor(private readonly repository: ISigningKeyRepository) {}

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

    private isCacheValid(): boolean {
        if (!this.currentKeyCache || !this.cacheExpiryTime) return false;
        return Date.now() < this.cacheExpiryTime;
    }

    private setCacheKey(key: SigningKeyOidc): void {
        this.currentKeyCache = key;
        this.cacheExpiryTime = Date.now() + this.cacheTTL;
    }

    private clearCache(): void {
        this.currentKeyCache = null;
        this.cacheExpiryTime = null;
    }

    public async getCurrentKey(): Promise<SigningKeyOidc> {
        // ตรวจสอบ cache ก่อน
        if (this.isCacheValid() && this.currentKeyCache) {
            // ตรวจสอบว่า key ใน cache ยังไม่ต้อง rotate
            if (!this.needsRotation(this.currentKeyCache)) {
                return this.currentKeyCache;
            }
            // ถ้าต้อง rotate ให้ clear cache
            this.clearCache();
        }

        let key = await this.repository.findActiveKey();

        if (!key) {
            key = await this.createKey();
            this.setCacheKey(key);
            return key;
        } else if (this.needsRotation(key)) {
            // Deactivate old key (MongoDB always provides _id after insert)
            await this.repository.deactivateKey(key._id!);

            // Generate new key
            key = await this.createKey();
            this.setCacheKey(key);
            return key;
        }

        this.setCacheKey(key);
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

    // Cache สำหรับ JWKS
    private jwksCache: { keys: any[] } | null = null;
    private jwksCacheExpiry: number | null = null;
    private readonly jwksCacheTTL = 10 * 60 * 1000; // Cache JWKS 10 นาที

    public async getJWKS(): Promise<{ keys: any[] }> {
        // ตรวจสอบ JWKS cache
        if (this.jwksCache && this.jwksCacheExpiry && Date.now() < this.jwksCacheExpiry) {
            return this.jwksCache;
        }

        const keys = await this.repository.findActiveKeys();
        const jwks = { keys: keys.map(k => k.jwk) };
        
        // เก็บลง cache
        this.jwksCache = jwks;
        this.jwksCacheExpiry = Date.now() + this.jwksCacheTTL;
        
        return jwks;
    }

    public clearJWKSCache(): void {
        this.jwksCache = null;
        this.jwksCacheExpiry = null;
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
