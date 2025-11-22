import { z } from 'zod';

const UserSchema = z.object({
    id: z.string(),
    username: z.string().min(3).max(30),
    email: z.string(),
    password: z.string().min(8),
    role: z.enum(['user', 'admin']),
    avatar: z.string().optional(),
    createdAt: z.string(),
    updatedAt: z.string(),
});

type IUser = z.infer<typeof UserSchema>;

const UserResponseSchema = UserSchema.omit({ password: true }).extend({
    href: z.string(),
});

type IUserResponse = z.infer<typeof UserResponseSchema>;

const signedUpSchema = z.object({
    username: z.string().min(3).max(30),
    email: z.string(),
    password: z.string().min(8),
    role: z.enum(['user', 'admin']).optional(),
    avatar: z.string().optional(),
});

type ISignedUpUser = z.infer<typeof signedUpSchema>;

const loginSchema = z.object({
    username: z.string(),
    password: z.string().min(8),
});

type ILoginUser = z.infer<typeof loginSchema>;

// if you want to filter by username or email only
// ต้องมีอย่างน้อย 1 ตัว Partial<{ username: string; email: string }>
const filterUserSchema = z.object({
    username: z.string(),
    email: z.string(),
})
type IFilterUser = z.infer<typeof filterUserSchema>;

//  Partial<{
//     username: string;
//     email: string;
// }>
type PartialFilterUser = Partial<z.infer<typeof filterUserSchema>>;


const EmailSchema = z
    .string()
    .trim()
    .toLowerCase()
    .refine((val) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val), {
        message: "Invalid email format",
    });

function isEmail(email: string): boolean {
    return EmailSchema.safeParse(email).success;
}

export {
    type IUser,
    UserSchema,
    type ISignedUpUser,
    signedUpSchema,
    type ILoginUser,
    loginSchema,
    type IFilterUser,
    filterUserSchema,
    type PartialFilterUser,
    type IUserResponse,
    UserResponseSchema,
    isEmail,
};