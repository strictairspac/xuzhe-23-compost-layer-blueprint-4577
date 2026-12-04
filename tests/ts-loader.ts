// 测试专用加载钩子：
// 1) 业务源码使用 Bundler 风格的无扩展名导入，Node 运行时补成 .ts；
// 2) resolveJsonModule 风格的 JSON 导入在此直接读取，免去 import attribute。
// 类型擦除仍由 --experimental-strip-types 完成。
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'

export async function resolve(specifier, context, nextResolve) {
  if (
    (specifier.startsWith('./') || specifier.startsWith('../')) &&
    !/\.[a-zA-Z0-9]+$/.test(specifier)
  ) {
    const parentURL = new URL(context.parentURL)
    const candidate = new URL(specifier + '.ts', parentURL)
    if (existsSync(fileURLToPath(candidate))) {
      return nextResolve(pathToFileURL(fileURLToPath(candidate)).href, context)
    }
  }
  return nextResolve(specifier, context)
}

export async function load(url, context, nextLoad) {
  if (url.endsWith('.json')) {
    const source = readFileSync(fileURLToPath(url), 'utf8')
    return { format: 'json', source, shortCircuit: true }
  }
  return nextLoad(url, context)
}
