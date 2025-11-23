import dotenv from 'dotenv';
dotenv.config();
interface IConfig {
    get<T>(key: string): T;
    set<T>(key: string, value: T): void;
    loadFromEnv(dest: string): void;
    loadFromFile(filePath: string): void;
    loadFromArgs(args: string[]): void;
    loadFromDefaults(): void;
    loadYaml(filePath: string): void;
    loadJson(filePath: string): void;
}

type Config = {
    port: number;
    mongoUri: string;
    redisUri?: string;
    hostname: string;
}
class ConfigManager {
    static readonly HTTP_PORT = 3000;
    constructor() { }
    get<T>(key: keyof Config): T {
        switch (key) {
            case 'port':
                return (process.env.PORT ? parseInt(process.env.PORT, 10) : ConfigManager.HTTP_PORT) as unknown as T;
            case 'mongoUri':
                if (!process.env.MONGO_URI) {
                    throw new Error('MONGO_URI is not defined in environment variables');
                }
                return process.env.MONGO_URI as unknown as T;
            case 'redisUri':
                return process.env.REDIS_URI as unknown as T;
            case 'hostname':
                return (process.env.HOSTNAME || 'localhost') as unknown as T;
            default:
                throw new Error(`Config key ${key} not found`);
        }
    }
}


const config = new ConfigManager();
export default config;
export type { IConfig, Config };
