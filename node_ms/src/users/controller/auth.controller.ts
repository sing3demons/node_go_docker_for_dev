import { type Request, type Response } from "express"
import type { UserService } from "../service/user.service.js";
import { validate } from "../../utils/validate.js";
import { loginSchema, signedUpSchema } from "../schema/user.js";

export class AuthController {
    constructor(private readonly userService: UserService) { }

    async login(req: Request, res: Response) {
        try {
            const validateBody = validate(loginSchema, req.body);
            if (!validateBody.success) {
                return res.status(400).json({
                    error: "invalid_request",
                });
            }

            const { username, password } = validateBody.data;
            const result = await this.userService.login(username, password);
            if (result.err) {
                return res.status(400).json({
                    error: "invalid_grant",
                });
            }
            return res.status(200).json({
                data: result.data,
            });
        } catch (error) {
            console.error("AuthController.login error:", error);
            return res.status(500).json({
                error: "server_error",
            });
        }
    }

    async register(req: Request, res: Response) {
        try {
            const validationResult = validate(signedUpSchema, req.body);
            if (!validationResult.success) {
                return {
                    err: true,
                    desc: validationResult.desc,
                    data: null,
                };
            }
            const result = await this.userService.registerUser(validationResult.data);
            if (result.err) {
                return res.status(400).json({
                    error: "invalid_request",
                });
            }
            return res.status(201).json({
                data: result.data,
            });
        } catch (error) {
            console.error("AuthController.register error:", error);
            return res.status(500).json({
                error: "server_error",
            });
        }
    }

    async getProfile(req: Request, res: Response) {
        try {
            const authHeader = req.headers.authorization;
            if (!authHeader || !authHeader.startsWith("Bearer ")) {
                return res.status(401).json({ error: "unauthorized" });
            }
            const token = authHeader.substring(7);
            const result = await this.userService.getProfile(token);
            if (result.err) {
                return res.status(401).json({ error: "unauthorized" });
            }
            return res.status(200).json({ data: result.data });
        } catch (error) {
            console.error("AuthController.getProfile error:", error);
            return res.status(500).json({ error: "server_error" });
        }
    }
}