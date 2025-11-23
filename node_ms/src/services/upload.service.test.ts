// Direct test for missing id to ensure coverage for line 46
test('validateUploadOptions throws for missing id (direct coverage)', () => {
  expect(() => {
    // @ts-expect-error
    validateUploadOptions({ token: 'T', file: Buffer.from('x') });
  }).toThrow('id required');
});
import { jest } from '@jest/globals';
import axios from 'axios';
import { UploadService, ValidationError, UploadError, backoffDelay, isRetryable, mapError, resolveFileSource, buildFormData, buildHeaders, mapResponse } from './upload.service.js';
import { validateUploadOptions } from './upload.service.js';
import { Readable } from 'stream';
import * as fs from 'fs';

describe('Pure helpers coverage', () => {
      test('validateUploadOptions throws for missing id (coverage)', () => {
        expect(() => {
          // @ts-expect-error
          validateUploadOptions({ token: 'T', file: Buffer.from('x') });
        }).toThrow('id required');
      });
    test('validateUploadOptions throws for missing id', () => {
      expect(() => {
        // @ts-expect-error
        validateUploadOptions({ token: 'T', file: Buffer.from('x') });
      }).toThrow('id required');
    });
  test('validateUploadOptions throws for missing token', () => {
    expect(() => {
      // @ts-expect-error
      validateUploadOptions({ id: 'x', file: Buffer.from('x') });
    }).toThrow('token required');
  });

  test('validateUploadOptions throws for missing file', () => {
    expect(() => {
      // @ts-expect-error
      validateUploadOptions({ id: 'x', token: 'T' });
    }).toThrow('file required');
  });

  test('resolveFileSource throws for not a file', () => {
    const dirPath = './tmp_test_dir2';
    if (!fs.existsSync(dirPath)) fs.mkdirSync(dirPath);
    expect(() => resolveFileSource(dirPath)).toThrow('file path not found');
    fs.rmdirSync(dirPath);
  });

  test('resolveFileSource throws for file path not found', () => {
    expect(() => resolveFileSource('notfound.txt')).toThrow('file path not found');
  });

  test('mapResponse throws for status >= 400', () => {
    expect(() => mapResponse({ status: 400, data: { error: 'fail' } } as any)).toThrow(UploadError);
  });

  test('mapResponse throws for missing href/id', () => {
    expect(() => mapResponse({ status: 200, data: { id: 'x' } } as any)).toThrow(UploadError);
    expect(() => mapResponse({ status: 200, data: { href: 'y' } } as any)).toThrow(UploadError);
    expect(() => mapResponse({ status: 200, data: {} } as any)).toThrow(UploadError);
  });

  test('mapError unknown error', () => {
    const err = mapError({});
    expect(err).toBeInstanceOf(UploadError);
    expect(err.message).toBe('unknown upload error');
  });

  test('isRetryable returns false for non-retryable', () => {
    expect(isRetryable(new UploadError('bad', 400))).toBe(false);
    expect(isRetryable(new UploadError('other error'))).toBe(false);
  });

  test('backoffDelay caps at 5000', () => {
    expect(backoffDelay(2000, 4)).toBe(5000);
    expect(backoffDelay(5000, 2)).toBe(5000);
  });
});

describe('UploadService', () => {
    test('mapError returns UploadError for ECONNRESET', () => {
      const err = mapError({ message: 'ECONNRESET' });
      expect(err).toBeInstanceOf(UploadError);
      expect(err.message).toBe('ECONNRESET');
    });

    test('mapError returns UploadError for ENOTFOUND', () => {
      const err = mapError({ message: 'ENOTFOUND' });
      expect(err).toBeInstanceOf(UploadError);
      expect(err.message).toBe('ENOTFOUND');
    });
  const baseURL = 'http://example.com';
  let requestSpy: jest.SpiedFunction<typeof axios.request>;
  let service: UploadService;

  beforeEach(() => {
    requestSpy = jest.spyOn(axios, 'request');
    requestSpy.mockReset();
    service = new UploadService(baseURL);
  });

  test('uploads buffer successfully', async () => {
    requestSpy.mockResolvedValue({ status: 200, data: { id: 'abc', href: 'http://host/images/abc.png' } } as any);
    const res = await service.upload({ id: 'abc', file: Buffer.from('data'), token: 'T' });
    expect(res).toEqual({ id: 'abc', href: 'http://host/images/abc.png' });
    expect(requestSpy).toHaveBeenCalled();
  });

  test('throws on missing id', async () => {
    await expect(service.upload({ id: '', file: Buffer.from('x'), token: 'T' })).rejects.toBeInstanceOf(ValidationError);
  });

  test('file path not found', async () => {
    await expect(service.upload({ id: 'x', file: 'no/such/file.png', token: 'T' })).rejects.toBeInstanceOf(ValidationError);
  });

  test('handles 400 error response', async () => {
    requestSpy.mockResolvedValue({ status: 400, data: { error: 'bad request' } } as any);
    await expect(service.upload({ id: 'i', file: Buffer.from('x'), token: 'T' })).rejects.toBeInstanceOf(UploadError);
  });

  test('handles timeout error', async () => {
    requestSpy.mockRejectedValue({ code: 'ETIMEDOUT', message: 'timeout' } as any);
    await expect(service.upload({ id: 'i', file: Buffer.from('x'), token: 'T', timeoutMs: 10 })).rejects.toBeInstanceOf(UploadError);
  });

  test('unexpected response shape', async () => {
    requestSpy.mockResolvedValue({ status: 200, data: { foo: 'bar' } } as any);
    await expect(service.upload({ id: 'i', file: Buffer.from('x'), token: 'T' })).rejects.toBeInstanceOf(UploadError);
  });

  test('retries on 500 then succeeds', async () => {
    requestSpy
      .mockResolvedValueOnce({ status: 500, data: { error: 'server blow up' } })
      .mockResolvedValueOnce({ status: 200, data: { id: 'ok', href: 'http://h/img/ok.png' } });
    const res = await service.upload({ id: 'ok', file: Buffer.from('x'), token: 'T', retries: 1 });
    expect(res).toEqual({ id: 'ok', href: 'http://h/img/ok.png' });
    expect(requestSpy).toHaveBeenCalledTimes(2);
  });

  test('retry exhaust returns last error', async () => {
    requestSpy.mockResolvedValue({ status: 503, data: { error: 'unavailable' } } as any);
    await expect(service.upload({ id: 'x', file: Buffer.from('x'), token: 'T', retries: 2, retryDelayMs: 10 })).rejects.toBeInstanceOf(UploadError);
    expect(requestSpy).toHaveBeenCalledTimes(3); // initial + 2 retries
  });

  test('does not retry 400', async () => {
    requestSpy.mockResolvedValue({ status: 400, data: { error: 'bad' } } as any);
    await expect(service.upload({ id: 'x', file: Buffer.from('x'), token: 'T', retries: 2 })).rejects.toBeInstanceOf(UploadError);
    expect(requestSpy).toHaveBeenCalledTimes(1);
  });

  test('retryable network timeout then success', async () => {
    requestSpy
      .mockRejectedValueOnce({ code: 'ETIMEDOUT', message: 'timeout' })
      .mockResolvedValueOnce({ status: 200, data: { id: 'net', href: 'http://h/img/net.png' } });
    const res = await service.upload({ id: 'net', file: Buffer.from('x'), token: 'T', retries: 1, retryDelayMs: 5 });
    expect(res).toEqual({ id: 'net', href: 'http://h/img/net.png' });
    expect(requestSpy).toHaveBeenCalledTimes(2);
  });

  test('helper isRetryable works', () => {
    expect(isRetryable(new UploadError('request timeout'))).toBe(true);
    expect(isRetryable(new UploadError('ECONNRESET'))).toBe(true);
    expect(isRetryable(new UploadError('bad request', 400))).toBe(false);
    expect(isRetryable(new UploadError('server', 502))).toBe(true);
  });

  test('backoffDelay caps', () => {
    const base = 200;
    const delays = [0,1,2,3,4].map(a => backoffDelay(base, a));
    expect(delays[0]).toBe(200);
    expect(delays[1]).toBe(400);
    expect(delays[2]).toBe(800);
    expect(delays[3]).toBe(1600);
  });

  test('isRetryable ENOTFOUND', () => {
    expect(isRetryable(new UploadError('ENOTFOUND host'))).toBe(true);
  });

  test('mapError wraps unknown error', () => {
    const err = mapError({ message: 'some random failure' });
    expect(err).toBeInstanceOf(UploadError);
    expect(err.message).toBe('some random failure');
  });

  test('mapError preserves UploadError instance', () => {
    const original = new UploadError('original', 502);
    const mapped = mapError(original);
    expect(mapped).toBe(original);
  });

  test('upload no retry on unknown non-retryable error', async () => {
    requestSpy.mockRejectedValue({ message: 'non retryable' } as any);
    await expect(service.upload({ id: 'x', file: Buffer.from('x'), token: 'T', retries: 3 })).rejects.toBeInstanceOf(UploadError);
    expect(requestSpy).toHaveBeenCalledTimes(1);
  });

  test('validation: file required', async () => {
    await expect(service.upload({ id: 'x', token: 'T' } as any)).rejects.toBeInstanceOf(ValidationError);
  });

  test('resolveFileSource with existing file path', async () => {
    const fs = await import('fs');
    const tmpPath = './tmp_test_file.txt';
    fs.writeFileSync(tmpPath, 'hello');
    requestSpy.mockResolvedValue({ status: 200, data: { id: 'fp', href: 'http://h/img/fp.png' } } as any);
    const result = await service.upload({ id: 'fp', file: tmpPath, token: 'T' });
    expect(result).toEqual({ id: 'fp', href: 'http://h/img/fp.png' });
    fs.unlinkSync(tmpPath);
  });

  test('resolveFileSource with directory path triggers path is not a file', async () => {
    const fs = await import('fs');
    const dirPath = './tmp_test_dir';
    if (!fs.existsSync(dirPath)) fs.mkdirSync(dirPath);
    await expect(service.upload({ id: 'd', file: dirPath, token: 'T' })).rejects.toBeInstanceOf(ValidationError);
    fs.rmdirSync(dirPath);
  });

  test('uploadFileOnce success (integration)', async () => {
    // Mock axios.request for uploadFileOnce integration
    const { uploadFileOnce } = await import('./upload.service.js');
    const axiosRequestSpy = jest.spyOn(axios, 'request');
    axiosRequestSpy.mockResolvedValue({ status: 200, data: { id: 'once', href: 'http://h/img/once.png' } });
    const buffer = Buffer.from('data');
    const result = await uploadFileOnce('http://localhost:1234', { id: 'once', file: buffer, token: 'T' });
    expect(result).toEqual({ id: 'once', href: 'http://h/img/once.png' });
    axiosRequestSpy.mockRestore();
  });

  test('catch block with UploadError rejection', async () => {
    requestSpy.mockRejectedValue(new UploadError('server exploded', 502) as any);
    await expect(service.upload({ id: 'c', file: Buffer.from('x'), token: 'T', retries: 0 })).rejects.toBeInstanceOf(UploadError);
  });

  test('helper resolveFileSource buffer and stream', () => {
    const bufResult = resolveFileSource(Buffer.from('hi'));
    expect(bufResult.filename).toBe('buffer.bin');
    const stream = Readable.from(Buffer.from('streamdata'));
    const streamResult = resolveFileSource(stream, 's.bin');
    expect(streamResult.filename).toBe('s.bin');
  });

  test('helper buildFormData + buildHeaders extra header', () => {
    const form = buildFormData('idx', Readable.from(Buffer.from('x')), 'file.txt');
    const headers = buildHeaders(form, 'TOKEN', { 'x-extra': 'v' });
    expect(headers.Authorization).toContain('Bearer TOKEN');
    expect(headers['x-extra']).toBe('v');
  });

  test('mapError ETIMEDOUT branch direct', () => {
    const err = mapError({ code: 'ETIMEDOUT' });
    expect(err.message).toBe('request timeout');
  });
});