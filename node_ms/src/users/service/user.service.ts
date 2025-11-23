import { validate } from "../../utils/validate.js";
import type { IUserRepository } from "../repository/user.repository.js";
import { isEmail, JWTPayloadSchema, loginSchema, signedUpSchema, UserResponseSchema, UserSchema, type ISignedUpUser, type IUserResponse } from "../schema/user.js";
import type { JwsService } from "../../services/jws.service.js";
import type { IPasswordService } from "../../services/password.service.js";
import config from "../../config.js";
import type { IUploadService, UploadOptions } from "../../services/upload.service.js";

export class UserService {
    constructor(
        private readonly userRepository: IUserRepository,
        private readonly passwordService: IPasswordService,
        private readonly jwtService: JwsService,
        private readonly uploadService: IUploadService,
    ) { }

    async registerUser(data: ISignedUpUser) {
        const exists = await this.userRepository.userIsExist({ username: data.username, email: data.email });
        if (exists.err) {
            return {
                err: true,
                desc: exists.desc,
                data: null,
            };
        }

        // hash password here before save to db
        const hashedPassword = await this.passwordService.hash(data.password);
        const body: ISignedUpUser = {
            ...data,
            password: hashedPassword,
        };

        const result = await this.userRepository.createUser(body);
        if (result.err) {
            return {
                err: true,
                desc: result.desc,
                data: null,
            };
        }

        const userResponse = validate(UserSchema, result.result);
        if (!userResponse.success) {
            return {
                err: true,
                desc: userResponse.desc,
                data: null,
            };
        }
        return {
            err: false,
            desc: "success",
            data: {
                id: userResponse.data.id,
                href: config.get<string>('hostname') + `/api/v1/users/${userResponse.data.id}`,
            },
        }
    }


    async login(username: string, password: string) {
        try {
            const isEmailUser = isEmail(username);
            const filter = isEmailUser ? { email: username } : { username };

            const userResult = await this.userRepository.findUserByUsername(filter);
            if (userResult.err) {
                return {
                    err: true,
                    desc: userResult.desc,
                    data: null,
                };
            }

            const user = userResult.result;
            const isPasswordValid = await this.passwordService.verify(user.password, password);
            if (!isPasswordValid) {
                return {
                    err: true,
                    desc: "invalid_credentials",
                    data: null,
                };
            }


            const userResponse = validate(UserSchema, user);
            if (!userResponse.success) {
                return {
                    err: true,
                    desc: userResponse.desc,
                    data: null,
                };
            }

            // generate jwt token 
            const userPayload = {
                sub: userResponse.data.id,
                username: userResponse.data.username,
                email: userResponse.data.email,
                role: userResponse.data.role,
                iss: config.get<string>('hostname'),
            };

            const token = await this.jwtService.sign(userPayload);

            return {
                err: false,
                desc: "success",
                data: {
                    access_token: token,
                    token_type: "Bearer",
                },
            };

        } catch (error) {
            return {
                err: true,
                desc: (error as Error).message,
                data: null,
            };
        }
    }

    async getProfile(token: string) {
        try {
            const decoded = await this.jwtService.verify(token);
            if (!decoded) {
                return {
                    err: true,
                    desc: "invalid_token",
                    data: null,
                };
            }

            // JWTPayloadSchema
            const validateResult = validate(JWTPayloadSchema, decoded);
            if (!validateResult.success) {
                return {
                    err: true,
                    desc: "invalid_token_payload",
                    data: null,
                };
            }

            const userResult = await this.userRepository.findUserById(validateResult.data.sub);
            if (userResult.err) {
                return {
                    err: true,
                    desc: userResult.desc,
                    data: null,
                };
            }

            const userResponse = validate(UserResponseSchema, {
                ...userResult.result,
                href: config.get<string>('hostname') + `/api/v1/users/${userResult.result.id}`,

            });
            if (!userResponse.success) {
                return {
                    err: true,
                    desc: userResponse.desc,
                    data: null,
                };
            }

            return {
                err: false,
                desc: "success",
                data: userResponse.data,
            };

        } catch (error) {
            return {
                err: true,
                desc: (error as Error).message,
                data: null,
            };
        }
    }

    async uploadAvatar(opt: UploadOptions) {
        try {
            const { id, href } = await this.uploadService.upload(opt);
            const updateResult = await this.userRepository.updateUserAvatar(opt.id, href);

            if (updateResult.err) {
                throw new Error(updateResult.desc);
            }

            return { id, href };
        } catch (error) {
            throw error;
        }
    }
}
