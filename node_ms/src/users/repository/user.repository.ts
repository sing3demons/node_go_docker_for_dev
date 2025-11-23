import { MongoClient, MongoError, type InsertOneResult, type UpdateResult } from 'mongodb';
import { v7 } from 'uuid';
import { filterUserSchema, UserSchema, type IFilterUser, type ISignedUpUser, type IUser, type PartialFilterUser } from '../schema/user.js';
import { validate } from '../../utils/validate.js';

export type IResult<T> = {
    err: false
    desc: "success"
    result: T
} | {
    err: true
    desc: string
    result: T | null
}


export interface IUserRepository {
    createUser(userData: ISignedUpUser): Promise<IResult<InsertOneResult<IUser>>>;
    findUserByUsername(filter: PartialFilterUser): Promise<IResult<IUser>>;
    userIsExist(filter: PartialFilterUser): Promise<IResult<boolean>>;
    findUserById(userId: string): Promise<IResult<IUser>>;
    updateUserAvatar(userId: string, avatarUrl: string): Promise<IResult<UpdateResult>>;
}
export class UserRepository implements IUserRepository {
    private dbName: string = 'app_db';
    private collectionName: string = 'users';

    constructor(private readonly dbClient: MongoClient) { }

    async createIndexes(): Promise<void> {
        const db = this.dbClient.db(this.dbName);
        const collection = db.collection<IUser>(this.collectionName);

        await collection.createIndex({ username: 1 }, { unique: true });
        await collection.createIndex({ email: 1 }, { unique: true });
    }

    async userIsExist(filter: PartialFilterUser): Promise<IResult<boolean>> {
        try {
            const validateResult = validate(filterUserSchema.partial().refine(data => data.username || data.email, {
                message: 'At least one of username or email must be provided',
            }), filter);

            if (!validateResult.success) {
                throw new Error(validateResult.desc);
            }

            const db = this.dbClient.db(this.dbName);
            const collection = db.collection<IUser>(this.collectionName);

            // username or email
            const exitUser = await collection.countDocuments(filter);

            return { err: false, desc: "success", result: exitUser > 0 };
        } catch (error) {
            return { err: true, desc: (error as Error).message, result: null };
        }
    }

    async createUser(userData: ISignedUpUser): Promise<IResult<InsertOneResult<IUser>>> {
        try {
            const db = this.dbClient.db(this.dbName);
            const collection = db.collection<IUser>(this.collectionName);

            const newUser: IUser = {
                ...userData,
                id: v7(),
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
                role: userData?.role || 'user',
            };

            const result = await collection.insertOne(newUser);

            return {
                err: false, desc: "success", result: {
                    ...result,
                    ...newUser,
                }
            };
        } catch (error) {
            if (error instanceof MongoError) {
                // duplicate key error
                if (error.code === 11000) {
                    return { err: true, desc: "duplicate_key_error", result: null };
                }
                // Network/Connection errors
                if (error.message.includes('ECONNREFUSED') || error.message.includes('ETIMEDOUT')) {
                    return { err: true, desc: "database_connection_error", result: null };
                }

                // Topology destroyed
                if (error.message.includes('topology') || error.message.includes('destroyed')) {
                    return { err: true, desc: "database_connection_lost", result: null };
                }

                // Authentication errors
                if (error.code === 18 || error.code === 13) {
                    return { err: true, desc: "database_auth_error", result: null };
                }

                // Invalid query/operation
                if (error.code === 2) {
                    return { err: true, desc: "invalid_query", result: null };
                }

                return { err: true, desc: `database_error: ${error.message}`, result: null };
            }

            return { err: true, desc: (error as Error).message, result: null };
        }
    }

    async findUserByUsername(filter: PartialFilterUser): Promise<IResult<IUser>> {
        try {
            // Validate filter input
            const validateResult = validate(filterUserSchema.partial().refine(data => data.username || data.email, {
                message: 'At least one of username or email must be provided',
            }), filter);

            if (!validateResult.success) {
                return { err: true, desc: validateResult.desc, result: null };
            }

            const db = this.dbClient.db(this.dbName);
            const collection = db.collection<IUser>(this.collectionName);

            const user = await collection.findOne(filter);

            if (!user) {
                return { err: true, desc: "user_not_found", result: null };
            }

            return { err: false, desc: "success", result: user };
        } catch (error) {
            if (error instanceof MongoError) {
                // Network/Connection errors
                if (error.message.includes('ECONNREFUSED') || error.message.includes('ETIMEDOUT')) {
                    return { err: true, desc: "database_connection_error", result: null };
                }

                // Topology destroyed
                if (error.message.includes('topology') || error.message.includes('destroyed')) {
                    return { err: true, desc: "database_connection_lost", result: null };
                }

                // Authentication errors
                if (error.code === 18 || error.code === 13) {
                    return { err: true, desc: "database_auth_error", result: null };
                }

                // Invalid query/operation
                if (error.code === 2) {
                    return { err: true, desc: "invalid_query", result: null };
                }

                return { err: true, desc: `database_error: ${error.message}`, result: null };
            }

            return { err: true, desc: (error as Error).message, result: null };
        }
    }

    // findUserById
    async findUserById(userId: string): Promise<IResult<IUser>> {
        try {
            const db = this.dbClient.db(this.dbName);
            const collection = db.collection<IUser>(this.collectionName);

            const user = await collection.findOne({ id: userId }, {
                projection: { password: 0 } // exclude password field
            });

            if (!user) {
                return { err: true, desc: "user_not_found", result: null };
            }

            return { err: false, desc: "success", result: user };
        } catch (error) {
            if (error instanceof MongoError) {
                // Network/Connection errors
                if (error.message.includes('ECONNREFUSED') || error.message.includes('ETIMEDOUT')) {
                    return { err: true, desc: "database_connection_error", result: null };
                }

                // Topology destroyed
                if (error.message.includes('topology') || error.message.includes('destroyed')) {
                    return { err: true, desc: "database_connection_lost", result: null };
                }

                // Authentication errors
                if (error.code === 18 || error.code === 13) {
                    return { err: true, desc: "database_auth_error", result: null };
                }

                // Invalid query/operation
                if (error.code === 2) {
                    return { err: true, desc: "invalid_query", result: null };
                }

                return { err: true, desc: `database_error: ${error.message}`, result: null };
            }

            return { err: true, desc: (error as Error).message, result: null };
        }
    }

    async updateUserAvatar(userId: string, avatarUrl: string): Promise<IResult<UpdateResult>> {
        try {
            const db = this.dbClient.db(this.dbName);
            const collection = db.collection<IUser>(this.collectionName);

            const updateResult = await collection.updateOne(
                { id: userId },
                {
                    $set: {
                        avatar: avatarUrl,
                        updatedAt: new Date().toISOString(),
                    }
                }
            );

            if (updateResult.matchedCount === 0) {
                return { err: true, desc: "user_not_found", result: null };
            }

            return { err: false, desc: "success", result: updateResult };
        } catch (error) {
            return { err: true, desc: (error as Error).message, result: null };
        }
    }
}