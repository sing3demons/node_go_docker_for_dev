import { MongoClient, Collection } from 'mongodb';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { JwsService } from './jws.service.js';
import fs from 'fs';
import crypto from 'crypto';
import { jwtVerify, importSPKI } from 'jose';

describe('JwsService', () => {
  let mongoServer: MongoMemoryServer;
  let mongoClient: MongoClient;
  let jwsService: JwsService;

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
    jwsService = new JwsService(mongoClient, 'oidc');
  });

  describe('Constructor', () => {
    it('should create instance with default dbName', () => {
      const service = new JwsService(mongoClient);
      expect(service).toBeInstanceOf(JwsService);
    });

    it('should create instance with custom dbName', () => {
      const service = new JwsService(mongoClient, 'custom_db');
      expect(service).toBeInstanceOf(JwsService);
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
    // Clean up key files
    const privateKeyPath = './private.pem';
    const publicKeyPath = './public.pem';
    if (fs.existsSync(privateKeyPath)) fs.unlinkSync(privateKeyPath);
    if (fs.existsSync(publicKeyPath)) fs.unlinkSync(publicKeyPath);
  });

  describe('Static Methods', () => {
    describe('generateKeyPairStatic', () => {
      it('should generate RSA key pair successfully', async () => {
        const keys = await JwsService.generateKeyPairStatic();

        expect(keys).toHaveProperty('privateKeyPem');
        expect(keys).toHaveProperty('publicKeyPem');
        expect(keys.privateKeyPem).toContain('BEGIN PRIVATE KEY');
        expect(keys.publicKeyPem).toContain('BEGIN PUBLIC KEY');
      });

      it('should reject on error', async () => {
        jest.spyOn(crypto, 'generateKeyPair').mockImplementation((type: any, options: any, callback: any) => {
          callback(new Error('Generation failed'), null, null);
        });

        await expect(JwsService.generateKeyPairStatic()).rejects.toThrow('Generation failed');
      });
    });

    describe('computeKidStatic', () => {
      it('should compute kid from public key', () => {
        const publicKey = 'test-public-key-content';
        const kid = JwsService.computeKidStatic(publicKey);

        expect(kid).toBeTruthy();
        expect(typeof kid).toBe('string');
        expect(kid).toHaveLength(64); // SHA256 hex length
      });

      it('should produce different kids for different keys', () => {
        const kid1 = JwsService.computeKidStatic('key1');
        const kid2 = JwsService.computeKidStatic('key2');

        expect(kid1).not.toBe(kid2);
      });

      it('should produce same kid for same key', () => {
        const publicKey = 'same-key';
        const kid1 = JwsService.computeKidStatic(publicKey);
        const kid2 = JwsService.computeKidStatic(publicKey);

        expect(kid1).toBe(kid2);
      });
    });

    describe('createJWKStatic', () => {
      it('should create JWK from public key PEM', async () => {
        const keys = await JwsService.generateKeyPairStatic();
        const jwk = await JwsService.createJWKStatic(keys.publicKeyPem);

        expect(jwk).toHaveProperty('kid');
        expect(jwk).toHaveProperty('use', 'sig');
        expect(jwk).toHaveProperty('alg', 'RS256');
        expect(jwk).toHaveProperty('kty', 'RSA');
        expect(jwk).toHaveProperty('n'); // RSA modulus
        expect(jwk).toHaveProperty('e'); // RSA exponent
      });
    });
  });

  describe('Key Creation', () => {
    describe('createKey - from files', () => {
      it('should create key from existing files', async () => {
        const keys = await JwsService.generateKeyPairStatic();

        // Write key files
        fs.writeFileSync('./private.pem', keys.privateKeyPem);
        fs.writeFileSync('./public.pem', keys.publicKeyPem);

        const key = await jwsService.getCurrentKey();

        expect(key).toHaveProperty('kid');
        expect(key).toHaveProperty('algorithm', 'RS256');
        expect(key).toHaveProperty('active', true);
        expect(key.privateKeyPem).toBe(keys.privateKeyPem);
        expect(key.publicKeyPem).toBe(keys.publicKeyPem);
      });
    });

    describe('createKey - generate new', () => {
      it('should generate new key if files do not exist', async () => {
        const key = await jwsService.getCurrentKey();

        expect(key).toHaveProperty('kid');
        expect(key).toHaveProperty('algorithm', 'RS256');
        expect(key).toHaveProperty('active', true);
        expect(key).toHaveProperty('createdAt');
        expect(key).toHaveProperty('expiresAt');
        expect(fs.existsSync('./private.pem')).toBe(true);
        expect(fs.existsSync('./public.pem')).toBe(true);
      });

      it('should save keys with correct file permissions', async () => {
        await jwsService.getCurrentKey();

        const privateStats = fs.statSync('./private.pem');
        const publicStats = fs.statSync('./public.pem');

        // Check file permissions (0o600 = 384, 0o644 = 420)
        expect(privateStats.mode & 0o777).toBe(0o600);
        expect(publicStats.mode & 0o777).toBe(0o644);
      });
    });

    describe('createKey - only private file exists', () => {
      it('should generate new key when only private file exists', async () => {
        const keys = await JwsService.generateKeyPairStatic();
        fs.writeFileSync('./private.pem', keys.privateKeyPem);

        const key = await jwsService.getCurrentKey();

        expect(key).toHaveProperty('kid');
        expect(fs.existsSync('./public.pem')).toBe(true);
      });
    });

    describe('createKey - only public file exists', () => {
      it('should generate new key when only public file exists', async () => {
        const keys = await JwsService.generateKeyPairStatic();
        fs.writeFileSync('./public.pem', keys.publicKeyPem);

        const key = await jwsService.getCurrentKey();

        expect(key).toHaveProperty('kid');
        expect(fs.existsSync('./private.pem')).toBe(true);
      });
    });

    describe('createKeyFromFiles - error handling', () => {
      it('should handle error when reading files', async () => {
        // Create invalid file to cause readFileSync error
        fs.writeFileSync('./private.pem', 'invalid-key-format');
        fs.writeFileSync('./public.pem', 'invalid-key-format');

        // This should throw an error when trying to create signing key from invalid PEM
        await expect(jwsService.getCurrentKey()).rejects.toThrow();
      });
    });
  });

  describe('Key Rotation', () => {
    it('should rotate key when expiration is near (< 24 hours)', async () => {
      // Clean up files first
      if (fs.existsSync('./private.pem')) fs.unlinkSync('./private.pem');
      if (fs.existsSync('./public.pem')) fs.unlinkSync('./public.pem');

      const firstKey = await jwsService.getCurrentKey();

      // Update key to expire soon (12 hours) and delete key files to force rotation
      const db = mongoClient.db('oidc');
      const now = new Date();
      const nearExpiry = new Date(now.getTime() + 12 * 60 * 60 * 1000);

      if (firstKey._id) {
        await db.collection('signing_keys_oidc').updateOne({ _id: firstKey._id }, { $set: { expiresAt: nearExpiry } });
      }

      // Delete key files to force new key generation
      if (fs.existsSync('./private.pem')) fs.unlinkSync('./private.pem');
      if (fs.existsSync('./public.pem')) fs.unlinkSync('./public.pem');

      const secondKey = await jwsService.getCurrentKey();

      expect(secondKey.kid).not.toBe(firstKey.kid);

      // Verify old key is deactivated
      const oldKey = firstKey._id ? await db.collection('signing_keys_oidc').findOne({ _id: firstKey._id }) : null;
      expect(oldKey?.active).toBe(false);
    });

    it('should not rotate key if expiration is far (> 24 hours)', async () => {
      const firstKey = await jwsService.getCurrentKey();
      const secondKey = await jwsService.getCurrentKey();

      expect(secondKey.kid).toBe(firstKey.kid);
      expect(secondKey._id).toEqual(firstKey._id);
    });

    it('should rotate key at exact threshold (24 hours)', async () => {
      // Clean up files first
      if (fs.existsSync('./private.pem')) fs.unlinkSync('./private.pem');
      if (fs.existsSync('./public.pem')) fs.unlinkSync('./public.pem');

      const firstKey = await jwsService.getCurrentKey();

      const db = mongoClient.db('oidc');
      const now = new Date();
      const exactThreshold = new Date(now.getTime() + 24 * 60 * 60 * 1000 - 1000);

      if (firstKey._id) {
        await db.collection('signing_keys_oidc').updateOne({ _id: firstKey._id }, { $set: { expiresAt: exactThreshold } });
      }

      // Delete key files to force new key generation
      if (fs.existsSync('./private.pem')) fs.unlinkSync('./private.pem');
      if (fs.existsSync('./public.pem')) fs.unlinkSync('./public.pem');

      const secondKey = await jwsService.getCurrentKey();

      expect(secondKey.kid).not.toBe(firstKey.kid);
    });

    it('should handle key rotation without expiration date', async () => {
      // Clean up files first
      if (fs.existsSync('./private.pem')) fs.unlinkSync('./private.pem');
      if (fs.existsSync('./public.pem')) fs.unlinkSync('./public.pem');

      const db = mongoClient.db('oidc');
      const keys = await JwsService.generateKeyPairStatic();
      const jwk = await JwsService.createJWKStatic(keys.publicKeyPem);

      // Save key files so getCurrentKey uses them
      fs.writeFileSync('./private.pem', keys.privateKeyPem);
      fs.writeFileSync('./public.pem', keys.publicKeyPem);

      await db.collection('signing_keys_oidc').insertOne({
        kid: 'test-kid',
        algorithm: 'RS256',
        privateKeyPem: keys.privateKeyPem,
        publicKeyPem: keys.publicKeyPem,
        jwk,
        createdAt: new Date(),
        updatedAt: new Date(),
        active: true,
      });

      const key = await jwsService.getCurrentKey();

      expect(key.kid).toBe('test-kid');
    });


  });

  describe('JWT Signing', () => {
    it('should sign JWT with default expiration (1h)', async () => {
      const payload = { sub: 'user123', name: 'Test User' };
      const token = await jwsService.sign(payload);

      expect(token).toBeTruthy();
      expect(typeof token).toBe('string');
      expect(token.split('.')).toHaveLength(3);
    });

    it('should sign JWT with custom expiration', async () => {
      const payload = { test: 'data' };
      const token = await jwsService.sign(payload, '2h');

      expect(token).toBeTruthy();
      expect(token.split('.')).toHaveLength(3);
    });

    it('should verify signed JWT correctly', async () => {
      // Clean up files first
      if (fs.existsSync('./private.pem')) fs.unlinkSync('./private.pem');
      if (fs.existsSync('./public.pem')) fs.unlinkSync('./public.pem');

      // สร้าง key และ sign token
      const payload = { sub: 'user123', name: 'Test User', email: 'test@example.com' };
      const token = await jwsService.sign(payload);
      
      // ใช้ key เดียวกันในการ verify
      const key = await jwsService.getCurrentKey();
      const publicKey = await importSPKI(key.publicKeyPem, 'RS256');

      const { payload: verified } = await jwtVerify(token, publicKey);

      expect(verified.sub).toBe('user123');
      expect(verified.name).toBe('Test User');
      expect(verified.email).toBe('test@example.com');
    });

    it('should include correct kid in JWT header', async () => {
      const token = await jwsService.sign({ test: 'data' });
      const key = await jwsService.getCurrentKey();

      const [headerB64] = token.split('.');
      const header = headerB64 ? JSON.parse(Buffer.from(headerB64, 'base64url').toString()) : {};

      expect(header.kid).toBe(key.kid);
      expect(header.alg).toBe('RS256');
    });

    it('should handle complex payload objects', async () => {
      const payload = {
        sub: 'user123',
        roles: ['admin', 'user'],
        metadata: { department: 'IT', level: 5 },
        permissions: { read: true, write: true },
      };

      const token = await jwsService.sign(payload);
      expect(token).toBeTruthy();
    });
  });

  describe('JWKS', () => {
    it('should return active keys in JWKS format', async () => {
      await jwsService.getCurrentKey();
      const jwks = await jwsService.getJWKS();

      expect(jwks).toHaveProperty('keys');
      expect(Array.isArray(jwks.keys)).toBe(true);
      expect(jwks.keys).toHaveLength(1);
      expect(jwks.keys[0]).toHaveProperty('kid');
      expect(jwks.keys[0]).toHaveProperty('use', 'sig');
      expect(jwks.keys[0]).toHaveProperty('alg', 'RS256');
    });

    it('should not return inactive keys', async () => {
      const key = await jwsService.getCurrentKey();

      const db = mongoClient.db('oidc');
      if (key._id) {
        await db.collection('signing_keys_oidc').updateOne({ _id: key._id }, { $set: { active: false } });
      }

      const jwks = await jwsService.getJWKS();

      expect(jwks.keys).toHaveLength(0);
    });

    it('should not return expired keys', async () => {
      const key = await jwsService.getCurrentKey();

      const db = mongoClient.db('oidc');
      const pastDate = new Date(Date.now() - 1000);
      if (key._id) {
        await db.collection('signing_keys_oidc').updateOne({ _id: key._id }, { $set: { expiresAt: pastDate } });
      }

      const jwks = await jwsService.getJWKS();

      expect(jwks.keys).toHaveLength(0);
    });

    it('should return multiple active keys', async () => {
      const db = mongoClient.db('oidc');

      // Create first key
      await jwsService.getCurrentKey();

      // Manually create second active key
      const keys2 = await JwsService.generateKeyPairStatic();
      const key2 = {
        kid: JwsService.computeKidStatic(keys2.publicKeyPem),
        algorithm: 'RS256',
        privateKeyPem: keys2.privateKeyPem,
        publicKeyPem: keys2.publicKeyPem,
        jwk: await JwsService.createJWKStatic(keys2.publicKeyPem),
        createdAt: new Date(),
        updatedAt: new Date(),
        expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
        active: true,
      };

      await db.collection('signing_keys_oidc').insertOne(key2);

      const jwks = await jwsService.getJWKS();

      expect(jwks.keys).toHaveLength(2);
    });

    it('should return empty array when no active keys', async () => {
      const jwks = await jwsService.getJWKS();

      expect(jwks.keys).toHaveLength(0);
    });

    it('should handle keys without expiresAt field', async () => {
      const db = mongoClient.db('oidc');
      const keys = await JwsService.generateKeyPairStatic();
      const jwk = await JwsService.createJWKStatic(keys.publicKeyPem);
      const kid = JwsService.computeKidStatic(keys.publicKeyPem);

      await db.collection('signing_keys_oidc').insertOne({
        kid,
        algorithm: 'RS256',
        privateKeyPem: keys.privateKeyPem,
        publicKeyPem: keys.publicKeyPem,
        jwk,
        createdAt: new Date(),
        updatedAt: new Date(),
        active: true,
      });

      const jwks = await jwsService.getJWKS();

      expect(jwks.keys).toHaveLength(1);
      expect(jwks.keys[0]?.kid).toBe(kid);
    });
  });

  describe('Key Cleanup', () => {
    it('should cleanup expired inactive keys older than 7 days', async () => {
      const db = mongoClient.db('oidc');
      const now = new Date();
      const oldDate = new Date(now.getTime() - 8 * 24 * 60 * 60 * 1000);

      await db.collection('signing_keys_oidc').insertOne({
        kid: 'old-key',
        algorithm: 'RS256',
        privateKeyPem: 'test-private',
        publicKeyPem: 'test-public',
        createdAt: oldDate,
        updatedAt: oldDate,
        expiresAt: oldDate,
        active: false,
      });

      const deletedCount = await jwsService.cleanupOldKeys();

      expect(deletedCount).toBe(1);
    });

    it('should not cleanup recent inactive keys (< 7 days)', async () => {
      const db = mongoClient.db('oidc');
      const now = new Date();
      const recentDate = new Date(now.getTime() - 3 * 24 * 60 * 60 * 1000);

      await db.collection('signing_keys_oidc').insertOne({
        kid: 'recent-key',
        algorithm: 'RS256',
        privateKeyPem: 'test-private',
        publicKeyPem: 'test-public',
        createdAt: recentDate,
        updatedAt: recentDate,
        expiresAt: recentDate,
        active: false,
      });

      const deletedCount = await jwsService.cleanupOldKeys();

      expect(deletedCount).toBe(0);
    });

    it('should not cleanup active keys', async () => {
      await jwsService.getCurrentKey();

      const deletedCount = await jwsService.cleanupOldKeys();

      expect(deletedCount).toBe(0);
    });

    it('should cleanup multiple old keys', async () => {
      const db = mongoClient.db('oidc');
      const now = new Date();
      const oldDate = new Date(now.getTime() - 10 * 24 * 60 * 60 * 1000);

      await db.collection('signing_keys_oidc').insertMany([
        {
          kid: 'old-key-1',
          algorithm: 'RS256',
          privateKeyPem: 'test-1',
          publicKeyPem: 'test-1',
          createdAt: oldDate,
          updatedAt: oldDate,
          expiresAt: oldDate,
          active: false,
        },
        {
          kid: 'old-key-2',
          algorithm: 'RS256',
          privateKeyPem: 'test-2',
          publicKeyPem: 'test-2',
          createdAt: oldDate,
          updatedAt: oldDate,
          expiresAt: oldDate,
          active: false,
        },
      ]);

      const deletedCount = await jwsService.cleanupOldKeys();

      expect(deletedCount).toBe(2);
    });

    it('should log cleanup result', async () => {
      const consoleSpy = jest.spyOn(console, 'log').mockImplementation();
      await jwsService.cleanupOldKeys();

      expect(consoleSpy).toHaveBeenCalledWith(expect.stringContaining('Cleanup old keys: deleted'));
      consoleSpy.mockRestore();
    });

    it('should handle deleteMany returning undefined deletedCount', async () => {
      const db = mongoClient.db('oidc');
      
      // Mock deleteMany to return undefined deletedCount
      jest.spyOn(db.collection('signing_keys_oidc'), 'deleteMany').mockResolvedValueOnce({
        acknowledged: true,
        deletedCount: undefined as any,
      });

      const deletedCount = await jwsService.cleanupOldKeys();

      expect(deletedCount).toBe(0);
    });
  });

  describe('Edge Cases', () => {
    it('should handle database connection errors gracefully', async () => {
      await mongoClient.close();

      await expect(jwsService.getCurrentKey()).rejects.toThrow();

      // Reconnect for other tests
      const uri = mongoServer.getUri();
      mongoClient = new MongoClient(uri);
      await mongoClient.connect();
      jwsService = new JwsService(mongoClient, 'oidc');
    });
  });
});
