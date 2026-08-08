import { S3Client, DeleteObjectCommand, PutObjectCommand, GetObjectCommand, ListObjectsV2Command } from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'
import type { Readable } from 'node:stream'

export interface S3Config {
  bucket: string
  region: string
  endpoint: string | undefined
  accessKeyId: string | undefined
  secretAccessKey: string | undefined
}

let config: S3Config = {
  bucket: process.env.S3_BUCKET ?? 'family-files',
  region: process.env.AWS_REGION ?? 'us-east-1',
  endpoint: process.env.S3_ENDPOINT || undefined,
  accessKeyId: process.env.AWS_ACCESS_KEY_ID || undefined,
  secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY || undefined,
}

function makeClient(cfg: S3Config): S3Client {
  return new S3Client({
    region: cfg.region,
    ...(cfg.endpoint ? { endpoint: cfg.endpoint, forcePathStyle: true } : {}),
    ...(cfg.accessKeyId && cfg.secretAccessKey
      ? { credentials: { accessKeyId: cfg.accessKeyId, secretAccessKey: cfg.secretAccessKey } }
      : {}),
  })
}

let s3 = makeClient(config)

export function reconfigureS3(partial: Partial<S3Config>) {
  config = { ...config, ...partial }
  s3 = makeClient(config)
}

export function getS3Config(): S3Config {
  return { ...config }
}

export function getBucket(): string {
  return config.bucket
}

export async function presignedPutUrl(key: string, mimeType: string, expiresIn = 300): Promise<string> {
  return getSignedUrl(
    s3,
    new PutObjectCommand({ Bucket: config.bucket, Key: key, ContentType: mimeType }),
    { expiresIn },
  )
}

export async function presignedGetUrl(key: string, expiresIn = 3600): Promise<string> {
  return getSignedUrl(
    s3,
    new GetObjectCommand({ Bucket: config.bucket, Key: key }),
    { expiresIn },
  )
}

export async function deleteObject(key: string): Promise<void> {
  await s3.send(new DeleteObjectCommand({ Bucket: config.bucket, Key: key }))
}

export async function uploadStream(key: string, body: Readable, contentType: string, contentLength: number): Promise<void> {
  await s3.send(new PutObjectCommand({
    Bucket: config.bucket,
    Key: key,
    Body: body,
    ContentType: contentType,
    ContentLength: contentLength,
  }))
}

export interface S3ObjectStream {
  body: Readable
  contentType: string
  contentLength: number | undefined
}

export async function streamObject(key: string): Promise<S3ObjectStream> {
  const res = await s3.send(new GetObjectCommand({ Bucket: config.bucket, Key: key }))
  return {
    body: res.Body as Readable,
    contentType: res.ContentType ?? 'application/octet-stream',
    contentLength: res.ContentLength,
  }
}

export async function testConnection(): Promise<string | null> {
  try {
    await s3.send(new ListObjectsV2Command({ Bucket: config.bucket, MaxKeys: 1 }))
    return null
  } catch (err: unknown) {
    const e = err as { name?: string; message?: string; $metadata?: { httpStatusCode?: number } }
    const status = e.$metadata?.httpStatusCode
    const name = e.name && e.name !== 'Error' && e.name !== 'UnknownError' ? e.name : null
    const msg = e.message ?? String(err)
    const parts = [name, status ? `HTTP ${status}` : null, msg].filter(Boolean)
    return parts.join(' — ')
  }
}

export function s3Key(...parts: string[]): string {
  return parts.join('/')
}
