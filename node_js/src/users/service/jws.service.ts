import fs from "fs";
import path from "path";
import crypto from "crypto";
import { SignJWT, exportJWK } from "jose";
import type { ISigningKeyRepository, SigningKeyOidc } from "../repository/signing-key.repository.js";

export class JwsService {
    private repository: ISigningKeyRepository;
    private keyFilePath = {
        private: path.resolve("./private.pem"),
        public: path.resolve("./public.pem")
    };
    private rotationThresholdMs = 24 * 60 * 60 * 1000; // 1 วัน
    private keyExpiryMs = 30 * 24 * 60 * 60 * 1000; // 30 วัน
    private cleanupRetentionMs = 7 * 24 * 60 * 60 * 1000; // 7 วัน

    constructor(repository: ISigningKeyRepository) {
        this.repository = repository;
    }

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
        let key = await this.repository.findActiveKey();

        if (!key) {
            return await this.createKey();
        } else if (this.needsRotation(key)) {
            // Deactivate old key (MongoDB always provides _id after insert)
            await this.repository.deactivateKey(key._id!);

            // Generate new key
            return await this.createKey();
        }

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

    public async getJWKS(): Promise<{ keys: any[] }> {
        const keys = await this.repository.findActiveKeys();
        return { keys: keys.map(k => k.jwk) };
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
