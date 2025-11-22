import argon2 from "argon2";

export interface IPasswordService {
    hash(password: string): Promise<string>;
    verify(hash: string, password: string): Promise<boolean>;
}

export class PasswordService implements IPasswordService {
    async hash(password: string): Promise<string> {
        return argon2.hash(password, {
            type: argon2.argon2id,          // ปลอดภัยสุด
            memoryCost: 2 ** 16,            // 64MB
            hashLength: 32,
            timeCost: 3,
            parallelism: 1,
        });
    }

    async verify(hash: string, password: string): Promise<boolean> {
        return argon2.verify(hash, password);
    }
}
