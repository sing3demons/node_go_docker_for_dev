import { MemoryCacheProvider } from './memory-cache.provider.js';

describe('MemoryCacheProvider', () => {
  let cacheProvider: MemoryCacheProvider;

  beforeEach(() => {
    cacheProvider = new MemoryCacheProvider();
  });

  describe('Basic Operations', () => {
    it('should set and get value', async () => {
      await cacheProvider.set('key1', 'value1', 1000);
      
      const value = await cacheProvider.get<string>('key1');
      
      expect(value).toBe('value1');
    });

    it('should return null for non-existent key', async () => {
      const value = await cacheProvider.get<string>('non-existent');
      
      expect(value).toBeNull();
    });

    it('should delete key', async () => {
      await cacheProvider.set('key1', 'value1', 1000);
      await cacheProvider.delete('key1');
      
      const value = await cacheProvider.get<string>('key1');
      
      expect(value).toBeNull();
    });

    it('should clear all cache', async () => {
      await cacheProvider.set('key1', 'value1', 1000);
      await cacheProvider.set('key2', 'value2', 1000);
      
      await cacheProvider.clear();
      
      const value1 = await cacheProvider.get<string>('key1');
      const value2 = await cacheProvider.get<string>('key2');
      
      expect(value1).toBeNull();
      expect(value2).toBeNull();
    });
  });

  describe('TTL (Time To Live)', () => {
    it('should expire after TTL', async () => {
      await cacheProvider.set('key1', 'value1', 100); // 100ms TTL
      
      // Wait for expiry
      await new Promise(resolve => setTimeout(resolve, 150));
      
      const value = await cacheProvider.get<string>('key1');
      
      expect(value).toBeNull();
    });

    it('should not expire before TTL', async () => {
      await cacheProvider.set('key1', 'value1', 200); // 200ms TTL
      
      // Wait less than TTL
      await new Promise(resolve => setTimeout(resolve, 50));
      
      const value = await cacheProvider.get<string>('key1');
      
      expect(value).toBe('value1');
    });

    it('should handle different TTL for different keys', async () => {
      await cacheProvider.set('short', 'value1', 100); // 100ms
      await cacheProvider.set('long', 'value2', 300);  // 300ms
      
      await new Promise(resolve => setTimeout(resolve, 150));
      
      const shortValue = await cacheProvider.get<string>('short');
      const longValue = await cacheProvider.get<string>('long');
      
      expect(shortValue).toBeNull();
      expect(longValue).toBe('value2');
    });
  });

  describe('has() method', () => {
    it('should return true for existing key', async () => {
      await cacheProvider.set('key1', 'value1', 1000);
      
      const exists = await cacheProvider.has('key1');
      
      expect(exists).toBe(true);
    });

    it('should return false for non-existent key', async () => {
      const exists = await cacheProvider.has('non-existent');
      
      expect(exists).toBe(false);
    });

    it('should return false for expired key', async () => {
      await cacheProvider.set('key1', 'value1', 100);
      
      await new Promise(resolve => setTimeout(resolve, 150));
      
      const exists = await cacheProvider.has('key1');
      
      expect(exists).toBe(false);
    });
  });

  describe('Complex Data Types', () => {
    it('should cache objects', async () => {
      const obj = { name: 'John', age: 30, tags: ['admin', 'user'] };
      await cacheProvider.set('user', obj, 1000);
      
      const cached = await cacheProvider.get<typeof obj>('user');
      
      expect(cached).toEqual(obj);
    });

    it('should cache arrays', async () => {
      const arr = [1, 2, 3, 4, 5];
      await cacheProvider.set('numbers', arr, 1000);
      
      const cached = await cacheProvider.get<typeof arr>('numbers');
      
      expect(cached).toEqual(arr);
    });

    it('should cache nested objects', async () => {
      const data = {
        user: { id: 1, name: 'John' },
        settings: { theme: 'dark', lang: 'en' },
        permissions: ['read', 'write']
      };
      await cacheProvider.set('data', data, 1000);
      
      const cached = await cacheProvider.get<typeof data>('data');
      
      expect(cached).toEqual(data);
    });
  });

  describe('cleanupExpired()', () => {
    it('should cleanup expired entries', async () => {
      await cacheProvider.set('key1', 'value1', 100); // expires
      await cacheProvider.set('key2', 'value2', 1000); // not expires
      
      await new Promise(resolve => setTimeout(resolve, 150));
      
      const cleaned = cacheProvider.cleanupExpired();
      
      expect(cleaned).toBe(1);
      expect(await cacheProvider.get('key1')).toBeNull();
      expect(await cacheProvider.get('key2')).toBe('value2');
    });

    it('should return 0 when no expired entries', async () => {
      await cacheProvider.set('key1', 'value1', 1000);
      
      const cleaned = cacheProvider.cleanupExpired();
      
      expect(cleaned).toBe(0);
    });

    it('should cleanup multiple expired entries', async () => {
      await cacheProvider.set('key1', 'value1', 100);
      await cacheProvider.set('key2', 'value2', 100);
      await cacheProvider.set('key3', 'value3', 100);
      
      await new Promise(resolve => setTimeout(resolve, 150));
      
      const cleaned = cacheProvider.cleanupExpired();
      
      expect(cleaned).toBe(3);
    });
  });

  describe('size()', () => {
    it('should return cache size', async () => {
      expect(cacheProvider.size()).toBe(0);
      
      await cacheProvider.set('key1', 'value1', 1000);
      expect(cacheProvider.size()).toBe(1);
      
      await cacheProvider.set('key2', 'value2', 1000);
      expect(cacheProvider.size()).toBe(2);
      
      await cacheProvider.delete('key1');
      expect(cacheProvider.size()).toBe(1);
    });

    it('should not count expired entries after cleanup', async () => {
      await cacheProvider.set('key1', 'value1', 100);
      await cacheProvider.set('key2', 'value2', 1000);
      
      expect(cacheProvider.size()).toBe(2);
      
      await new Promise(resolve => setTimeout(resolve, 150));
      cacheProvider.cleanupExpired();
      
      expect(cacheProvider.size()).toBe(1);
    });
  });

  describe('Edge Cases', () => {
    it('should handle setting same key multiple times', async () => {
      await cacheProvider.set('key1', 'value1', 1000);
      await cacheProvider.set('key1', 'value2', 1000);
      
      const value = await cacheProvider.get<string>('key1');
      
      expect(value).toBe('value2');
    });

    it('should handle zero TTL', async () => {
      await cacheProvider.set('key1', 'value1', 0);
      
      const value = await cacheProvider.get<string>('key1');
      
      expect(value).toBeNull();
    });

    it('should handle negative TTL', async () => {
      await cacheProvider.set('key1', 'value1', -1000);
      
      const value = await cacheProvider.get<string>('key1');
      
      expect(value).toBeNull();
    });

    it('should handle undefined values', async () => {
      await cacheProvider.set('key1', undefined, 1000);
      
      const value = await cacheProvider.get<undefined>('key1');
      
      expect(value).toBeUndefined();
    });

    it('should handle null values', async () => {
      await cacheProvider.set('key1', null, 1000);
      
      const value = await cacheProvider.get<null>('key1');
      
      expect(value).toBeNull();
    });
  });
});
