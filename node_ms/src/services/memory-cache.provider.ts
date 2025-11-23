import type { ICacheProvider } from './cache.interface.js';

/**
 * In-Memory Cache Provider
 * ใช้สำหรับ development หรือ single instance
 */
export class MemoryCacheProvider implements ICacheProvider {
    private cache: Map<string, { value: any; expiresAt: number }> = new Map();

    async get<T>(key: string): Promise<T | null> {
        const entry = this.cache.get(key);
        
        if (!entry) {
            return null;
        }

        // ตรวจสอบว่าหมดอายุหรือไม่
        if (Date.now() >= entry.expiresAt) {
            this.cache.delete(key);
            return null;
        }

        return entry.value as T;
    }

    async set<T>(key: string, value: T, ttlMs: number): Promise<void> {
        const expiresAt = Date.now() + ttlMs;
        this.cache.set(key, { value, expiresAt });
    }

    async delete(key: string): Promise<void> {
        this.cache.delete(key);
    }

    async clear(): Promise<void> {
        this.cache.clear();
    }

    async has(key: string): Promise<boolean> {
        const entry = this.cache.get(key);
        
        if (!entry) {
            return false;
        }

        // ตรวจสอบว่าหมดอายุหรือไม่
        if (Date.now() >= entry.expiresAt) {
            this.cache.delete(key);
            return false;
        }

        return true;
    }

    /**
     * Cleanup expired entries
     * สามารถเรียกใช้ใน background task
     */
    cleanupExpired(): number {
        let count = 0;
        const now = Date.now();

        for (const [key, entry] of this.cache.entries()) {
            if (now >= entry.expiresAt) {
                this.cache.delete(key);
                count++;
            }
        }

        return count;
    }

    /**
     * Get cache size
     */
    size(): number {
        return this.cache.size;
    }
}
