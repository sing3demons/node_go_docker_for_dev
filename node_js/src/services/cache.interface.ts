/**
 * Interface สำหรับ Cache Provider
 * รองรับทั้ง In-Memory และ Redis
 */
export interface ICacheProvider {
    /**
     * Get value from cache
     * @param key Cache key
     * @returns Cached value หรือ null ถ้าไม่มีหรือหมดอายุ
     */
    get<T>(key: string): Promise<T | null>;

    /**
     * Set value to cache with TTL
     * @param key Cache key
     * @param value Value to cache
     * @param ttlMs Time to live in milliseconds
     */
    set<T>(key: string, value: T, ttlMs: number): Promise<void>;

    /**
     * Delete cache by key
     * @param key Cache key
     */
    delete(key: string): Promise<void>;

    /**
     * Clear all cache
     */
    clear(): Promise<void>;

    /**
     * Check if key exists and not expired
     * @param key Cache key
     */
    has(key: string): Promise<boolean>;
}
