import type { ICacheProvider } from './cache.interface.js';

/**
 * Redis Cache Provider
 * ใช้สำหรับ production environment กับ multiple instances
 * 
 * TODO: Implement เมื่อต้องการใช้ Redis
 * - ติดตั้ง redis client (เช่น ioredis หรือ redis)
 * - Implement methods ตาม ICacheProvider interface
 * - Handle connection และ error handling
 * - Support for Redis cluster
 */
export class RedisCacheProvider implements ICacheProvider {
    // private redisClient: Redis;

    constructor(
        private readonly connectionString?: string,
        private readonly options?: any
    ) {
        // TODO: Initialize Redis client
        // this.redisClient = new Redis(connectionString, options);
        throw new Error('RedisCacheProvider not implemented yet. Use MemoryCacheProvider instead.');
    }

    async get<T>(key: string): Promise<T | null> {
        // TODO: Implement
        // const value = await this.redisClient.get(key);
        // if (!value) return null;
        // return JSON.parse(value) as T;
        throw new Error('Not implemented');
    }

    async set<T>(key: string, value: T, ttlMs: number): Promise<void> {
        // TODO: Implement
        // const ttlSeconds = Math.ceil(ttlMs / 1000);
        // await this.redisClient.setex(key, ttlSeconds, JSON.stringify(value));
        throw new Error('Not implemented');
    }

    async delete(key: string): Promise<void> {
        // TODO: Implement
        // await this.redisClient.del(key);
        throw new Error('Not implemented');
    }

    async clear(): Promise<void> {
        // TODO: Implement
        // await this.redisClient.flushdb();
        throw new Error('Not implemented');
    }

    async has(key: string): Promise<boolean> {
        // TODO: Implement
        // const exists = await this.redisClient.exists(key);
        // return exists === 1;
        throw new Error('Not implemented');
    }

    /**
     * Close Redis connection
     */
    async disconnect(): Promise<void> {
        // TODO: Implement
        // await this.redisClient.quit();
        throw new Error('Not implemented');
    }
}

/**
 * Factory function สำหรับสร้าง Cache Provider
 * 
 * @example
 * ```typescript
 * // Development - ใช้ In-Memory
 * const cache = createCacheProvider('memory');
 * 
 * // Production - ใช้ Redis
 * const cache = createCacheProvider('redis', {
 *   connectionString: 'redis://localhost:6379',
 *   options: { db: 0 }
 * });
 * ```
 */
export function createCacheProvider(
    type: 'memory' | 'redis',
    config?: { connectionString?: string; options?: any }
): ICacheProvider {
    if (type === 'redis') {
        if (!config?.connectionString) {
            throw new Error('Redis connection string is required');
        }
        return new RedisCacheProvider(config.connectionString, config.options);
    }
    
    // Default to memory cache
    const { MemoryCacheProvider } = require('./memory-cache.provider.js');
    return new MemoryCacheProvider();
}
