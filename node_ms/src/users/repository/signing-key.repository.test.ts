import { MongoClient, ObjectId } from 'mongodb';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { SigningKeyRepository } from './signing-key.repository.js';
import type { SigningKeyOidc } from './signing-key.repository.js';

describe('SigningKeyRepository', () => {
  let mongoServer: MongoMemoryServer;
  let mongoClient: MongoClient;
  let repository: SigningKeyRepository;

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    const uri = mongoServer.getUri();
    mongoClient = new MongoClient(uri);
    await mongoClient.connect();
  });

  afterAll(async () => {
    await mongoClient.close();
    await mongoServer.stop();
  });

  beforeEach(async () => {
    const db = mongoClient.db('oidc');
    await db.collection('signing_keys_oidc').deleteMany({});
    repository = new SigningKeyRepository(mongoClient, 'oidc');
  });

  describe('findActiveKey', () => {
    it('should return active key that has not expired', async () => {
      const key: SigningKeyOidc = {
        kid: 'test-kid',
        algorithm: 'RS256',
        privateKeyPem: 'private-key',
        publicKeyPem: 'public-key',
        jwk: { kid: 'test-kid' },
        createdAt: new Date(),
        updatedAt: new Date(),
        expiresAt: new Date(Date.now() + 1000 * 60 * 60),
        active: true,
      };

      await repository.insertKey(key);

      const found = await repository.findActiveKey();
      expect(found).not.toBeNull();
      expect(found?.kid).toBe('test-kid');
    });

    it('should return null when no active keys exist', async () => {
      const found = await repository.findActiveKey();
      expect(found).toBeNull();
    });

    it('should not return expired keys', async () => {
      const key: SigningKeyOidc = {
        kid: 'expired-kid',
        algorithm: 'RS256',
        privateKeyPem: 'private-key',
        publicKeyPem: 'public-key',
        jwk: { kid: 'expired-kid' },
        createdAt: new Date(),
        updatedAt: new Date(),
        expiresAt: new Date(Date.now() - 1000),
        active: true,
      };

      await repository.insertKey(key);

      const found = await repository.findActiveKey();
      expect(found).toBeNull();
    });

    it('should not return inactive keys', async () => {
      const key: SigningKeyOidc = {
        kid: 'inactive-kid',
        algorithm: 'RS256',
        privateKeyPem: 'private-key',
        publicKeyPem: 'public-key',
        jwk: { kid: 'inactive-kid' },
        createdAt: new Date(),
        updatedAt: new Date(),
        expiresAt: new Date(Date.now() + 1000 * 60 * 60),
        active: false,
      };

      await repository.insertKey(key);

      const found = await repository.findActiveKey();
      expect(found).toBeNull();
    });

    it('should return key without expiresAt', async () => {
      const key: SigningKeyOidc = {
        kid: 'no-expiry-kid',
        algorithm: 'RS256',
        privateKeyPem: 'private-key',
        publicKeyPem: 'public-key',
        jwk: { kid: 'no-expiry-kid' },
        createdAt: new Date(),
        updatedAt: new Date(),
        active: true,
      };

      await repository.insertKey(key);

      const found = await repository.findActiveKey();
      expect(found).not.toBeNull();
      expect(found?.kid).toBe('no-expiry-kid');
    });
  });

  describe('insertKey', () => {
    it('should insert key and return it with _id', async () => {
      const key: SigningKeyOidc = {
        kid: 'new-kid',
        algorithm: 'RS256',
        privateKeyPem: 'private-key',
        publicKeyPem: 'public-key',
        jwk: { kid: 'new-kid' },
        createdAt: new Date(),
        updatedAt: new Date(),
        active: true,
      };

      const inserted = await repository.insertKey(key);

      expect(inserted).toHaveProperty('_id');
      expect(inserted.kid).toBe('new-kid');
    });
  });

  describe('deactivateKey', () => {
    it('should deactivate key by id', async () => {
      const key: SigningKeyOidc = {
        kid: 'active-kid',
        algorithm: 'RS256',
        privateKeyPem: 'private-key',
        publicKeyPem: 'public-key',
        jwk: { kid: 'active-kid' },
        createdAt: new Date(),
        updatedAt: new Date(),
        active: true,
      };

      const inserted = await repository.insertKey(key);

      await repository.deactivateKey(inserted._id!);

      const found = await repository.findActiveKey();
      expect(found).toBeNull();
    });
  });

  describe('findActiveKeys', () => {
    it('should return all active keys', async () => {
      const key1: SigningKeyOidc = {
        kid: 'key-1',
        algorithm: 'RS256',
        privateKeyPem: 'private-key-1',
        publicKeyPem: 'public-key-1',
        jwk: { kid: 'key-1' },
        createdAt: new Date(),
        updatedAt: new Date(),
        expiresAt: new Date(Date.now() + 1000 * 60 * 60),
        active: true,
      };

      const key2: SigningKeyOidc = {
        kid: 'key-2',
        algorithm: 'RS256',
        privateKeyPem: 'private-key-2',
        publicKeyPem: 'public-key-2',
        jwk: { kid: 'key-2' },
        createdAt: new Date(),
        updatedAt: new Date(),
        expiresAt: new Date(Date.now() + 1000 * 60 * 60),
        active: true,
      };

      await repository.insertKey(key1);
      await repository.insertKey(key2);

      const keys = await repository.findActiveKeys();
      expect(keys).toHaveLength(2);
    });

    it('should not return inactive or expired keys', async () => {
      const activeKey: SigningKeyOidc = {
        kid: 'active-key',
        algorithm: 'RS256',
        privateKeyPem: 'private-key',
        publicKeyPem: 'public-key',
        jwk: { kid: 'active-key' },
        createdAt: new Date(),
        updatedAt: new Date(),
        expiresAt: new Date(Date.now() + 1000 * 60 * 60),
        active: true,
      };

      const inactiveKey: SigningKeyOidc = {
        kid: 'inactive-key',
        algorithm: 'RS256',
        privateKeyPem: 'private-key',
        publicKeyPem: 'public-key',
        jwk: { kid: 'inactive-key' },
        createdAt: new Date(),
        updatedAt: new Date(),
        expiresAt: new Date(Date.now() + 1000 * 60 * 60),
        active: false,
      };

      const expiredKey: SigningKeyOidc = {
        kid: 'expired-key',
        algorithm: 'RS256',
        privateKeyPem: 'private-key',
        publicKeyPem: 'public-key',
        jwk: { kid: 'expired-key' },
        createdAt: new Date(),
        updatedAt: new Date(),
        expiresAt: new Date(Date.now() - 1000),
        active: true,
      };

      await repository.insertKey(activeKey);
      await repository.insertKey(inactiveKey);
      await repository.insertKey(expiredKey);

      const keys = await repository.findActiveKeys();
      expect(keys).toHaveLength(1);
      expect(keys[0]?.kid).toBe('active-key');
    });

    it('should return empty array when no active keys', async () => {
      const keys = await repository.findActiveKeys();
      expect(keys).toHaveLength(0);
    });
  });

  describe('deleteOldKeys', () => {
    it('should delete keys older than cutoff date', async () => {
      const oldKey: SigningKeyOidc = {
        kid: 'old-key',
        algorithm: 'RS256',
        privateKeyPem: 'private-key',
        publicKeyPem: 'public-key',
        jwk: { kid: 'old-key' },
        createdAt: new Date(Date.now() - 10 * 24 * 60 * 60 * 1000),
        updatedAt: new Date(Date.now() - 10 * 24 * 60 * 60 * 1000),
        expiresAt: new Date(Date.now() - 10 * 24 * 60 * 60 * 1000),
        active: false,
      };

      await repository.insertKey(oldKey);

      const cutoff = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
      const deletedCount = await repository.deleteOldKeys(cutoff);

      expect(deletedCount).toBe(1);
    });

    it('should not delete keys newer than cutoff date', async () => {
      const recentKey: SigningKeyOidc = {
        kid: 'recent-key',
        algorithm: 'RS256',
        privateKeyPem: 'private-key',
        publicKeyPem: 'public-key',
        jwk: { kid: 'recent-key' },
        createdAt: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000),
        updatedAt: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000),
        expiresAt: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000),
        active: false,
      };

      await repository.insertKey(recentKey);

      const cutoff = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
      const deletedCount = await repository.deleteOldKeys(cutoff);

      expect(deletedCount).toBe(0);
    });

    it('should not delete active keys', async () => {
      const activeKey: SigningKeyOidc = {
        kid: 'active-old-key',
        algorithm: 'RS256',
        privateKeyPem: 'private-key',
        publicKeyPem: 'public-key',
        jwk: { kid: 'active-old-key' },
        createdAt: new Date(Date.now() - 10 * 24 * 60 * 60 * 1000),
        updatedAt: new Date(Date.now() - 10 * 24 * 60 * 60 * 1000),
        expiresAt: new Date(Date.now() - 10 * 24 * 60 * 60 * 1000),
        active: true,
      };

      await repository.insertKey(activeKey);

      const cutoff = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
      const deletedCount = await repository.deleteOldKeys(cutoff);

      expect(deletedCount).toBe(0);
    });
  });

  describe('Custom dbName', () => {
    it('should work with default database name', async () => {
      const defaultRepo = new SigningKeyRepository(mongoClient);

      const key: SigningKeyOidc = {
        kid: 'default-key',
        algorithm: 'RS256',
        privateKeyPem: 'private-key',
        publicKeyPem: 'public-key',
        jwk: { kid: 'default-key' },
        createdAt: new Date(),
        updatedAt: new Date(),
        active: true,
      };

      await defaultRepo.insertKey(key);

      const found = await defaultRepo.findActiveKey();
      expect(found).not.toBeNull();
      expect(found?.kid).toBe('default-key');
    });

    it('should work with custom database name', async () => {
      const customRepo = new SigningKeyRepository(mongoClient, 'custom_db');

      const key: SigningKeyOidc = {
        kid: 'custom-key',
        algorithm: 'RS256',
        privateKeyPem: 'private-key',
        publicKeyPem: 'public-key',
        jwk: { kid: 'custom-key' },
        createdAt: new Date(),
        updatedAt: new Date(),
        active: true,
      };

      await customRepo.insertKey(key);

      const found = await customRepo.findActiveKey();
      expect(found).not.toBeNull();
      expect(found?.kid).toBe('custom-key');
    });
  });
});
