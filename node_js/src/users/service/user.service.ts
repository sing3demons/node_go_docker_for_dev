import { validate } from "../../utils/validate.js";
import type { IUserRepository } from "../repository/user.repository.js";
import { isEmail, loginSchema, signedUpSchema, UserResponseSchema, type ISignedUpUser, type IUserResponse } from "../schema/user.js";
import type { IPasswordService } from "./password.service.js";

export class UserService {
    constructor(private readonly userRepository: IUserRepository, private readonly passwordService: IPasswordService) { }

    async registerUser(userData: Record<string, unknown>) {
        const validationResult = validate(signedUpSchema, userData);
        if (!validationResult.success) {
            return {
                err: true,
                desc: validationResult.desc,
                data: null,
            };
        }

        const exists = await this.userRepository.userIsExist({ username: validationResult.data.username, email: validationResult.data.email });
        if (exists.err) {
            return {
                err: true,
                desc: exists.desc,
                data: null,
            };
        }

        // hash password here before save to db
        const hashedPassword = await this.passwordService.hash(validationResult.data.password);
        const body: ISignedUpUser = {
            ...validationResult.data,
            password: hashedPassword,
        };

        return await this.userRepository.createUser(body);
    }


    async login(username: string, password: string) {
        try {
            // const validateResult = validate(loginSchema, { username, password });
            // if (!validateResult.success) {
            //     return {
            //         err: true,
            //         desc: validateResult.desc,
            //         data: null,
            //     };
            // }
            // check username is username or email
            // validate email format regex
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

            const userResponse: IUserResponse = UserResponseSchema.parse({
                ...user,
                href: `/users/${user.id}`,
            });

            return {
                err: false,
                desc: "success",
                data: userResponse,
            };

        } catch (error) {
            return {
                err: true,
                desc: (error as Error).message,
                data: null,
            };
        }
    }
}