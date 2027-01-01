/**
 * Lets `node --test` run the real app modules (TSX, `@/` alias) with React effects.
 * Native modules are replaced by small fakes. Application code is never replaced, only what it stands on.
 */
import { registerHooks } from "node:module"
import { existsSync, readFileSync, statSync } from "node:fs"
import { fileURLToPath, pathToFileURL } from "node:url"
import path from "node:path"
import ts from "typescript"

const root = path.resolve(import.meta.dirname, "..")
const FAKES = pathToFileURL(path.join(import.meta.dirname, "fakes.mjs")).href

/** Module name to the names the app imports from it. All come from fakes.mjs. */
const NATIVE = {
  "@clerk/expo": ["useAuth", "useUser", "isClerkAPIResponseError"],
  "@clerk/expo/legacy": ["useSignIn", "useSignUp"],
  "@react-native-async-storage/async-storage": ["AsyncStorage as default"],
  "react-native": ["AppState", "StyleSheet", "Platform", "View"],
  "expo-crypto": ["randomUUID"],
  "expo/fetch": ["fakeFetch as fetch"],
  "expo-file-system": ["File", "Directory", "Paths"],
  "expo-image": ["Image"],
  "expo-image-manipulator": ["ImageManipulator", "SaveFormat"],
  "expo-image-picker": ["getPendingResultAsync"],
  "expo-network": ["getNetworkStateAsync", "addNetworkStateListener"],
  "expo-router": ["Redirect", "Stack", "useLocalSearchParams", "useRouter"],
  "expo-constants": ["Constants as default"],
  "expo-secure-store": ["getItemAsync", "setItemAsync", "deleteItemAsync"],
  "@/components/ui": ["Screen", "StatusView"],
  "@/theme": ["colors"],
  "@/lib/env": ["getApiBaseUrl", "ApiUrlConfigurationError"],
}

function resolveFile(base) {
  for (const candidate of [base, `${base}.ts`, `${base}.tsx`, path.join(base, "index.ts"), path.join(base, "index.tsx")]) {
    if (existsSync(candidate) && statSync(candidate).isFile()) return pathToFileURL(candidate).href
  }
  return null
}

registerHooks({
  resolve(specifier, context, next) {
    if (specifier in NATIVE) return { url: `fake:${specifier}`, format: "module", shortCircuit: true }
    const inApp = context.parentURL?.startsWith("file:") && !context.parentURL.includes("node_modules")
    const base = specifier.startsWith("@/")
      ? path.join(root, "src", specifier.slice(2))
      : inApp && specifier.startsWith(".")
        ? path.resolve(path.dirname(fileURLToPath(context.parentURL)), specifier)
        : null
    const url = base ? resolveFile(base) : null
    return url ? { url, shortCircuit: true } : next(specifier, context)
  },
  load(url, context, next) {
    if (url.startsWith("fake:")) {
      const names = NATIVE[url.slice(5)].join(", ")
      return { format: "module", source: `export { ${names} } from ${JSON.stringify(FAKES)}`, shortCircuit: true }
    }
    if (/\.tsx?$/.test(url) && !url.includes("node_modules")) {
      const source = ts.transpileModule(readFileSync(fileURLToPath(url), "utf8"), {
        compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
      }).outputText
      return { format: "module", source, shortCircuit: true }
    }
    return next(url, context)
  },
})
