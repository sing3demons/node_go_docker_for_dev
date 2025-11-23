import type { MongoClient, Collection, ObjectId } from "mongodb";

export type SigningKeyOidc = {
    _id?: ObjectId;
    kid: string;
    algorithm: string;
    privateKeyPem: string;
    publicKeyPem: string;
    jwk?: any;
    createdAt: Date;
    updatedAt: Date;
    expiresAt?: Date;
    active: boolean;
}

export type ISigningKeyRepository = {
    findActiveKey(): Promise<SigningKeyOidc | null>;
    insertKey(key: SigningKeyOidc): Promise<SigningKeyOidc>;
    deactivateKey(keyId: ObjectId): Promise<void>;
    findActiveKeys(): Promise<SigningKeyOidc[]>;
    deleteOldKeys(cutoffDate: Date): Promise<number>;
}

export class SigningKeyRepository implements ISigningKeyRepository {
    private collection: Collection<SigningKeyOidc>;
    private mongoClient: MongoClient;
    private dbName: string;

    constructor(mongoClient: MongoClient, dbName = "oidc") {
        this.mongoClient = mongoClient;
        this.dbName = dbName;
        this.collection = this.mongoClient.db(this.dbName).collection("signing_keys_oidc");
    }

    async createIndexes(): Promise<void> {
        await this.collection.createIndex({ kid: 1 }, { unique: true });
        await this.collection.createIndex({ active: 1, expiresAt: 1 });
        // { expire_at: 1 }, { expireAfterSeconds: 0 }
        await this.collection.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
    }

    async findActiveKey(): Promise<SigningKeyOidc | null> {
        const now = new Date();
        return await this.collection.findOne({
            active: true,
            $or: [{ expiresAt: { $exists: false } }, { expiresAt: { $gt: now } }]
        }) as SigningKeyOidc | null;
    }

    async insertKey(key: SigningKeyOidc): Promise<SigningKeyOidc> {
        await this.collection.insertOne(key);
        return key;
    }

    async deactivateKey(keyId: ObjectId): Promise<void> {
        await this.collection.updateOne(
            { _id: keyId },
            { $set: { active: false, updatedAt: new Date() } }
        );
    }

    async findActiveKeys(): Promise<SigningKeyOidc[]> {
        const now = new Date();
        return await this.collection
            .find({
                active: true,
                $or: [{ expiresAt: { $exists: false } }, { expiresAt: { $gt: now } }]
            })
            .toArray() as SigningKeyOidc[];
    }

    async deleteOldKeys(cutoffDate: Date): Promise<number> {
        const result = await this.collection.deleteMany({
            active: false,
            expiresAt: { $lte: cutoffDate }
        });
        return result.deletedCount || 0;
    }
}
