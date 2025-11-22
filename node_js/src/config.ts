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

class Config {
    static readonly HTTP_PORT = 3000;
}