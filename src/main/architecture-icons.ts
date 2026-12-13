import { nativeImage } from 'electron';
import { mkdir, readFile, readdir, realpath, stat, writeFile } from 'node:fs/promises';
import { join, sep } from 'node:path';
import type { ResourceIcons } from '../shared/architecture';

const iconPaths = {
  ec2: 'Arch_Compute/48/Arch_Amazon-EC2_48.png',
  lambda: 'Arch_Compute/48/Arch_AWS-Lambda_48.png',
  dynamodb: 'Arch_Databases/48/Arch_Amazon-DynamoDB_48.png',
  s3: 'Arch_Storage/48/Arch_Amazon-Simple-Storage-Service_48.png',
  cloudfront: 'Arch_Networking-Content-Delivery/48/Arch_Amazon-CloudFront_48.png',
  waf: 'Arch_Security-Identity/48/Arch_AWS-WAF_48.png',
};

async function loadImage(path: string) {
  const info = await stat(path);
  if (!info.isFile() || info.size < 24 || info.size > 64 * 1024) return undefined;
  const buffer = await readFile(path);
  if (buffer.readUInt32BE(0) !== 0x89504e47 || buffer.readUInt32BE(4) !== 0x0d0a1a0a) return undefined;
  const width = buffer.readUInt32BE(16);
  const height = buffer.readUInt32BE(20);
  if (!width || !height || width > 256 || height > 256) return undefined;
  const icon = nativeImage.createFromBuffer(buffer);
  return icon.isEmpty() ? undefined : icon;
}

export async function readIcons(cache: string): Promise<ResourceIcons> {
  const entries = await Promise.all(Object.keys(iconPaths).map(async kind => {
    try {
      const icon = await loadImage(join(cache, `${kind}.png`));
      return icon ? [kind, icon.toDataURL()] as const : null;
    } catch {
      return null;
    }
  }));
  return Object.fromEntries(entries.filter(entry => entry !== null));
}

export async function importIcons(folder: string, cache: string) {
  const directory = await realpath(folder);
  const entries = await readdir(directory, { withFileTypes: true });
  const packageFolder = entries.find(entry => entry.isDirectory() && /^Architecture-Service-Icons_\d+$/.test(entry.name));
  const root = packageFolder ? join(directory, packageFolder.name) : directory;
  await mkdir(cache, { recursive: true });
  let count = 0;
  for (const [kind, relative] of Object.entries(iconPaths)) {
    try {
      const path = await realpath(join(root, relative));
      if (!path.startsWith(root + sep)) continue;
      const icon = await loadImage(path);
      if (icon) {
        await writeFile(join(cache, `${kind}.png`), icon.toPNG());
        count += 1;
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  }
  return count;
}
