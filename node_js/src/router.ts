import type { MongoClient } from "mongodb";
import { Router } from "express";
import { UserRepository } from "./users/repository/user.repository.js";
import { UserService } from "./users/service/user.service.js";
import { PasswordService, type IPasswordService } from "./services/password.service.js";
import { JwsService } from "./services/jws.service.js";
import { SigningKeyRepository } from "./users/repository/signing-key.repository.js";
import { AuthController } from "./users/controller/auth.controller.js";

export async function setupRouter(dbClient: MongoClient): Promise<Router> {
    const router: Router = Router();
    const userRepository = new UserRepository(dbClient);
    const signingKeyRepository = new SigningKeyRepository(dbClient);
    await signingKeyRepository.createIndexes();

    const passwordService: IPasswordService = new PasswordService();
    const jwtService: JwsService = new JwsService(signingKeyRepository);
    const userService = new UserService(userRepository, passwordService, jwtService);

    // Import and setup controllers here, e.g.:
    const authController = new AuthController(userService);
    router.post('/login', authController.login.bind(authController));
    router.post('/register', authController.register.bind(authController));

    return router;
}   