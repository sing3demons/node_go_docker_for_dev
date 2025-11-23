import { type Request, type Response } from "express"
import type { UserService } from "../service/user.service.js";
import { validate } from "../../utils/validate.js";
import { loginSchema, signedUpSchema } from "../schema/user.js";
import { IncomingForm } from "formidable";
import type { UploadOptions } from "../../services/upload.service.js";
import { createReadStream } from "fs";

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


    async updateProfile(req: Request, res: Response) {
        const form = new IncomingForm({
            multiples: false,
            keepExtensions: true,
            maxFiles: 1,
            maxFileSize: 20 * 1024 * 1024,
        });

        form.parse(req, async (err, fields, files) => {
            if (err) {
                console.error("Formidable error:", err);
                return res.status(400).json({ error: "Invalid multipart form" });
            }

            console.log("FIELDS:", fields);
            console.log("FILES:", files);

            if (!files.file || files.file.length === 0) {
                return res.status(400).json({ error: "No file uploaded" });
            }

            const file = files.file[0]; // PersistentFile
            if (!file?.filepath) {
                return res.status(400).json({ error: "File path not found" });
            }

            const stream = createReadStream(file.filepath);

            const opts: UploadOptions = {
                id: String(fields.id?.[0] || ""),
                file: stream,
                filename: file?.originalFilename || "",
                token: req.headers.authorization?.replace(/^Bearer /, "") || "",
                timeoutMs: 15000,
                retries: 3,
            };

            try {
                const result = await this.userService.uploadAvatar(opts);
                return res.json(result);
            } catch (uploadErr) {
                console.error(uploadErr);
                return res.status(500).json({ error: (uploadErr as Error).message });
            }
        });
    }

}

