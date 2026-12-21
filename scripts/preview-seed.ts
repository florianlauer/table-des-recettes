import { execFileSync } from 'node:child_process'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ConvexHttpClient } from 'convex/browser'
import { z } from 'zod'
import { api } from '../convex/_generated/api.js'
import type { Doc, Id } from '../convex/_generated/dataModel.js'
import { withIllustration, withSearchText } from '../convex/lib/recipeWrites.js'

const origin = 'https://recettes-api.convex.flauercase.dev'
const concurrency = 5

// The public URLs contain UUIDs, whereas snapshot attachments need Convex document IDs.
// _storage is system table 540. See convex-backend/crates/value/src/id_v6.rs.
function newStorageId(): Id<'_storage'> {
  const bytes = Buffer.concat([Buffer.from([0x9c, 0x04]), randomBytes(16)])
  let low = 0
  let high = 0
  for (const byte of bytes) {
    low = (low + byte) & 255
    high = (high + low) & 255
  }
  const bits = [...bytes, low, high]
    .map((byte) => byte.toString(2).padStart(8, '0'))
    .join('')
  return bits.replace(/.{5}/g, (group) =>
    '0123456789abcdefghjkmnpqrstvwxyz'.charAt(parseInt(group, 2)),
  ) as Id<'_storage'>
}

async function downloadImage(url: string, directory: string) {
  const prefix = origin + '/api/storage/'
  if (
    !url.startsWith(prefix) ||
    !z.uuid().safeParse(url.slice(prefix.length)).success
  ) {
    throw new Error('URL hors du stockage public des recettes')
  }
  const response = await fetch(url, {
    redirect: 'error',
    signal: AbortSignal.timeout(30000),
  })
  const contentType = response.headers.get('content-type')
  if (
    !response.ok ||
    !contentType ||
    !/^image\/(webp|jpeg|png)$/.test(contentType)
  ) {
    throw new Error('Réponse image invalide')
  }
  const bytes = Buffer.from(await response.arrayBuffer())
  const id = newStorageId()
  await writeFile(
    join(directory, '_storage', id + '.' + contentType.slice(6)),
    bytes,
  )
  return {
    _id: id,
    _creationTime: Date.now(),
    internalId: randomUUID(),
    contentType,
    size: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('base64'),
  }
}

async function snapshotRecipe(
  client: ConvexHttpClient,
  slug: string,
  directory: string,
) {
  const detail = await client.query(api.recipes.getBySlug, { slug })
  if (!detail || detail.slug !== slug)
    throw new Error('Recette publiée introuvable')
  const { title, type, servings, ingredients, steps, imageUrl } = detail
  const image = imageUrl ? await downloadImage(imageUrl, directory) : undefined
  const now = Date.now()
  const document: Omit<
    Doc<'recipes'>,
    '_id' | '_creationTime'
  > = withIllustration(
    withSearchText({
      title,
      type,
      slug,
      steps,
      servings: servings ?? undefined,
      ingredients: ingredients.map(({ raw, quantity, unit, label }) => ({
        raw,
        quantity,
        unit,
        label,
      })),
      ingredientsInferred: false,
      status: 'published' as const,
      publishedAt: now,
      imageStorageId: image?._id,
      beautifiedAccepted: false,
      noPhotoAvailable: false,
      beautifyStatus: 'idle' as const,
    }),
    now,
  )
  return { image, document }
}

export async function createPreviewSeed(destination: string) {
  const client = new ConvexHttpClient(origin, {
    fetch: (input, init) =>
      fetch(input, {
        ...init,
        redirect: 'error',
        signal: AbortSignal.timeout(30000),
      }),
  })
  const rows = await client.query(api.recipes.browse, {})
  if (!rows.length) throw new Error('Aucune recette publiée')
  const directory = await mkdtemp(join(tmpdir(), 'preview-seed-'))
  try {
    await mkdir(join(directory, 'recipes'))
    await mkdir(join(directory, '_storage'))
    const recipes: string[] = []
    const images: string[] = []
    for (let i = 0; i < rows.length; i += concurrency) {
      const entries = await Promise.all(
        rows
          .slice(i, i + concurrency)
          .map(({ slug }) => snapshotRecipe(client, slug, directory)),
      )
      for (const { image, document } of entries) {
        recipes.push(JSON.stringify(document) + '\n')
        if (image) images.push(JSON.stringify(image) + '\n')
      }
    }
    await writeFile(
      join(directory, 'recipes/documents.jsonl'),
      recipes.join(''),
    )
    await writeFile(
      join(directory, '_storage/documents.jsonl'),
      images.join(''),
    )
    execFileSync(
      'python3',
      ['-m', 'zipfile', '-c', resolve(destination), 'recipes', '_storage'],
      { cwd: directory },
    )
    return { recipes: recipes.length, images: images.length }
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
}

if (
  process.argv[1] &&
  fileURLToPath(import.meta.url) === resolve(process.argv[1])
) {
  const [destination, ...extra] = process.argv.slice(2)
  if (!destination || extra.length)
    throw new Error('Usage: tsx scripts/preview-seed.ts <snapshot.zip>')
  console.log(await createPreviewSeed(destination))
}
