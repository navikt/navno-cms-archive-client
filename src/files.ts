// The entry `/files`: the bytes of a file from the bucket of the archive, and the name of the object they are in.
export { type BucketFileStoreOptions, createBucketFileStore } from './bucketFileStore.ts';
export { type FileStore, OBJECT_NAME, objectNameOf } from './fileStore.ts';
