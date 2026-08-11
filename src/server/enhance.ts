import { randomUUID } from 'node:crypto'
import { spawn } from 'node:child_process'
import { mkdir, readdir, rm } from 'node:fs/promises'
import { join } from 'node:path'

import { config } from '~/server/config'

export class EnhancementUnavailableError extends Error {}
export class EnhancementFailedError extends Error {}

function run(cmd: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: ['ignore', 'ignore', 'pipe'] })
    let stderr = ''
    child.stderr.on('data', (chunk: Buffer) => (stderr += chunk))
    child.on('error', (err) => {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
        reject(new EnhancementUnavailableError(`${cmd} was not found.`))
      } else {
        reject(err)
      }
    })
    child.on('close', (code) => {
      if (code === 0) resolve()
      else
        reject(
          new EnhancementFailedError(
            `${cmd} exited with code ${code}${stderr ? `: ${stderr.trim()}` : ''}`,
          ),
        )
    })
  })
}

/**
 * Cleans an audio file with DeepFilterNet before transcription.
 * Decodes the upload to 48 kHz mono WAV with ffmpeg, then runs the
 * `deep-filter` binary. Returns the path to the enhanced WAV.
 */
export async function enhanceAudio(inputPath: string): Promise<string> {
  const id = randomUUID()
  const workDir = config.storage.dir
  await mkdir(workDir, { recursive: true })

  const pcmPath = join(workDir, `${id}-48k.wav`)
  const boostedPath = join(workDir, `${id}-boosted.wav`)
  const outDir = join(workDir, `${id}-enhanced`)
  const leveledPath = join(workDir, `${id}-leveled.wav`)

  try {
    await run(config.enhancement.ffmpeg, [
      '-y',
      '-i',
      inputPath,
      '-ar',
      '48000',
      '-ac',
      '1',
      '-sample_fmt',
      's16',
      pcmPath,
    ])
    await run(config.enhancement.ffmpeg, [
      '-y',
      '-i',
      pcmPath,
      '-af',
      'loudnorm=I=-16:TP=-1.5:LRA=11',
      '-ar',
      '48000',
      '-ac',
      '1',
      boostedPath,
    ])
    await mkdir(outDir, { recursive: true })
    await run(config.enhancement.bin, [
      '-D',
      '-m',
      config.enhancement.model,
      '-o',
      outDir,
      boostedPath,
    ])
    const files = await readdir(outDir)
    if (files.length === 0) {
      throw new EnhancementFailedError('deep-filter produced no output file.')
    }
    await run(config.enhancement.ffmpeg, [
      '-y',
      '-i',
      join(outDir, files[0]),
      '-af',
      'loudnorm=I=-16:TP=-1.5:LRA=11',
      '-ar',
      '48000',
      '-ac',
      '1',
      leveledPath,
    ])
    return leveledPath
  } finally {
    await rm(pcmPath, { force: true }).catch(() => {})
    await rm(boostedPath, { force: true }).catch(() => {})
    await rm(outDir, { recursive: true, force: true }).catch(() => {})
  }
}
