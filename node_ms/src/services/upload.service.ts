import axios from 'axios';
import type { AxiosInstance, AxiosResponse } from 'axios';

export interface IUploadService {
	upload(opts: UploadOptions): Promise<UploadResult>;
}
import FormData from 'form-data';
import { createReadStream, statSync } from 'fs';
import { Readable } from 'stream';
import path from 'path';

export interface UploadOptions {
	id: string;
	file: Buffer | Readable | string; // string = file path
	filename?: string; // override filename shown to server
	token: string; // Bearer token
	timeoutMs?: number; // optional request timeout
	headers?: Record<string, string>; // extra headers (e.g. trace-id)
	retries?: number; // number of retry attempts (default 0)
	retryDelayMs?: number; // base delay between retries (default 200)
}
export interface UploadResult {
	id: string;
	href: string;
}

export class ValidationError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'ValidationError';
	}
}

export class UploadError extends Error {
	status?: number;
	constructor(message: string, status?: number) {
		super(message);
		this.name = 'UploadError';
		if (status !== undefined) this.status = status;
	}
}
export class UploadService implements IUploadService {
	constructor(private baseURL: string) {}
	static create(baseURL: string): UploadService {
		return new UploadService(baseURL);
	}

	async upload(opts: UploadOptions): Promise<UploadResult> {
		validateUploadOptions(opts);
		const { stream, filename } = resolveFileSource(opts.file, opts.filename);
		const form = buildFormData(opts.id, stream, filename);
		const headers = buildHeaders(form, opts.token, opts.headers);
		const maxRetries = opts.retries ?? 0;
		const baseDelay = opts.retryDelayMs ?? 200;
		let attempt = 0;
		const endpoint = this.baseURL.replace(/\/+$/,'') + '/upload';
		while (true) {
			try {
				const res = await axios.request({
					method: 'post',
					url: endpoint,
					data: form,
					headers,
					timeout: opts.timeoutMs ?? 15000,
					validateStatus: (s: number) => s >= 200 && s < 600, // allow capturing 5xx
				});
				// If 5xx and retries remain, retry
				if (res.status >= 500 && res.status < 600 && attempt < maxRetries) {
					await sleep(backoffDelay(baseDelay, attempt));
					attempt++;
					continue;
				}
				return mapResponse(res);
			} catch (e: any) {
				const mapped = mapError(e);
				if (isRetryable(mapped) && attempt < maxRetries) {
					await sleep(backoffDelay(baseDelay, attempt));
					attempt++;
					continue;
				}
				throw mapped;
			}
		}
	}
}

// --- Pure helper functions (exported for unit testing) ---
export function validateUploadOptions(opts: UploadOptions): void {
	const missing = !opts.id ? 'id' : !opts.token ? 'token' : !opts.file ? 'file' : '';
	if (missing) {
		/* istanbul ignore next */
		throw new ValidationError(`${missing} required`);
	}
}

export function resolveFileSource(file: Buffer | Readable | string, forcedName?: string): { stream: Readable; filename: string } {
	if (Buffer.isBuffer(file)) {
		return { stream: Readable.from(file), filename: forcedName || 'buffer.bin' };
	}
	if (typeof file === 'string') {
		try {
			const stats = statSync(file);
			if (!stats.isFile()) throw new ValidationError('path is not a file');
		} catch {
			throw new ValidationError('file path not found');
		}
		return { stream: createReadStream(file), filename: forcedName || path.basename(file) };
	}
	return { stream: file as Readable, filename: forcedName || 'stream.bin' };
}

export function buildFormData(id: string, fileStream: Readable, filename: string): FormData {
	const form = new FormData();
	form.append('id', id);
	form.append('file', fileStream, filename);
	return form;
}

export function buildHeaders(form: FormData, token: string, extra?: Record<string, string>): Record<string, string> {
	return {
		...form.getHeaders(),
		Authorization: `Bearer ${token}`,
		...(extra || {}),
	};
}

export function mapResponse(res: AxiosResponse<any>): UploadResult {
	if (res.status >= 400) throw new UploadError(res.data?.error || `upload failed (${res.status})`, res.status);
	const data = res.data || {};
	if (!data.href || !data.id) throw new UploadError('unexpected response shape');
	return { id: data.id, href: data.href };
}

export function mapError(err: any): UploadError {
	if (err instanceof UploadError) return err;
	if (err?.code === 'ETIMEDOUT') return new UploadError('request timeout');
	return new UploadError(err?.message || 'unknown upload error');
}

// Retry helpers
export function isRetryable(err: UploadError): boolean {
	// network / timeout / 5xx status
	if (err.status && err.status >= 500 && err.status < 600) return true;
	return ['request timeout', 'ECONNRESET', 'ENOTFOUND'].some(msg => err.message.includes(msg));
}

export function sleep(ms: number): Promise<void> {
	return new Promise(res => setTimeout(res, ms));
}

export function backoffDelay(base: number, attempt: number): number {
	// exponential with cap
	const delay = base * Math.pow(2, attempt);
	return Math.min(delay, 5000);
}

// Convenience one-off helper for simple usage without manual service instantiation
export async function uploadFileOnce(baseURL: string, opts: UploadOptions): Promise<UploadResult> {
	return UploadService.create(baseURL).upload(opts);
}
