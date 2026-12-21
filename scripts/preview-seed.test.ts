// @vitest-environment node
import { execFileSync } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, test, vi } from 'vite-plus/test'
import { createPreviewSeed } from './preview-seed'

const origin = 'https://recettes-api.convex.flauercase.dev'
const imageUrl = origin + '/api/storage/188db3be-9c2c-4c64-9677-a698de41728a'
const recipe = {
  id: 'private-id',
  title: 'Riz au lait',
  slug: 'riz-au-lait',
  type: 'dessert',
  imageUrl,
  ingredients: [{ raw: '1 l de lait', scanId: 'private-scan' }],
  steps: ['Cuire'],
  servings: null,
  author: 'private-author',
}
let directory: string

afterEach(async () => {
  vi.unstubAllGlobals()
  if (directory) await rm(directory, { recursive: true, force: true })
})

async function seed(details: unknown, type = 'image/webp') {
  directory = await mkdtemp(join(tmpdir(), 'preview-seed-test-'))
  const archive = join(directory, 'seed.zip')
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    expect(init.redirect).toBe('error')
    if (url === origin + '/api/query') {
      if (typeof init.body !== 'string')
        throw new Error('Expected JSON request')
      const { path } = JSON.parse(init.body)
      expect(['recipes:browse', 'recipes:getBySlug']).toContain(path)
      return Response.json({
        status: 'success',
        value: path === 'recipes:browse' ? [recipe] : details,
      })
    }
    expect(url).toBe(imageUrl)
    return new Response('picture', { headers: { 'content-type': type } })
  })
  await createPreviewSeed(archive)
  return (name: string) =>
    execFileSync('unzip', ['-p', archive, name], { encoding: 'utf8' })
}

test('rebuilds public documents and links fresh storage IDs to the archived files', async () => {
  const read = await seed(recipe)
  const rows = read('recipes/documents.jsonl')
  expect(rows).not.toContain('private')
  expect(rows).not.toContain(origin)
  const file = JSON.parse(read('_storage/documents.jsonl'))
  expect(file._id).toMatch(/^[a-z0-9]{32}$/)
  expect(imageUrl).not.toContain(file.internalId)
  expect(read('_storage/' + file._id + '.webp')).toBe('picture')
  expect(JSON.parse(rows)).toMatchObject({
    status: 'published',
    slug: recipe.slug,
    titleKey: recipe.slug,
    searchText: expect.stringContaining('lait'),
    hasIllustration: true,
    imageStorageId: file._id,
  })
})

test('keeps recipes with no photograph', async () => {
  const read = await seed({ ...recipe, imageUrl: null })
  expect(JSON.parse(read('recipes/documents.jsonl'))).toMatchObject({
    hasIllustration: false,
  })
  expect(read('_storage/documents.jsonl')).toBe('')
})

test.each([
  'https://example.com/image',
  imageUrl + '?token=x',
  origin + '/api/query',
])('rejects non-public storage URL %s before fetching', async (url) => {
  await expect(seed({ ...recipe, imageUrl: url })).rejects.toThrow(/URL/)
})

test('rejects a non-image response', async () => {
  await expect(seed(recipe, 'text/html')).rejects.toThrow(/image/)
})

test('aborts if a recipe was unpublished during the export', async () => {
  await expect(seed(null)).rejects.toThrow(/publiée/)
})
