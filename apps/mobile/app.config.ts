import type { ConfigContext, ExpoConfig } from "expo/config"
import {
  decodeClerkPublishableKey,
  resolveMapsKeys,
  validateMapsKeys,
  validateMobilePublicEnv,
} from "./src/lib/mobile-public-env.ts"

type AppBuildEnv = "development" | "preview" | "production"

function resolveAppEnv(): AppBuildEnv {
  const raw = (process.env.APP_ENV ?? process.env.EAS_BUILD_PROFILE ?? "").trim().toLowerCase()
  if (raw === "preview" || raw === "production" || raw === "development") {
    return raw
  }
  // Local Metro / unset: treat as development (cleartext allowed for emulator defaults).
  return "development"
}

/**
 * Cleartext HTTP is only for local Nest (`http://…`) in development.
 * Preview and production never enable usesCleartextTraffic (HTTPS required).
 */
function allowCleartextTraffic(appEnv: AppBuildEnv): boolean {
  if (appEnv === "production" || appEnv === "preview") {
    return false
  }
  const apiUrl = process.env.EXPO_PUBLIC_API_URL?.trim() ?? ""
  if (!apiUrl) {
    // Local Metro / emulator defaults use http://10.0.2.2 or localhost.
    return true
  }
  return apiUrl.startsWith("http://")
}

function displayName(appEnv: AppBuildEnv): string {
  switch (appEnv) {
    case "development":
      return "Ringerlabs Survey (Dev)"
    case "preview":
      return "Ringerlabs Survey (Preview)"
    case "production":
      // Keep the established store-facing name unless product asks to rebrand.
      return "Ringerlabs Survey"
    default: {
      const _exhaustive: never = appEnv
      return _exhaustive
    }
  }
}

/**
 * `eas build` runs `expo config` twice. The first run only learns the project ID and sees just the eas.json `env`,
 * because EAS downloads its variables afterwards. An error there stops every build, even with correct variables.
 * So a local `expo config` may report missing variables as a warning. Bundles, native builds and everything on the
 * EAS server (EAS_BUILD=true) still stop, and so does a value that is present but wrong.
 */
function mayMissPublicEnv(): boolean {
  return process.env.EAS_BUILD !== "true" && process.argv[2] === "config"
}

export default ({ config }: ConfigContext): ExpoConfig => {
  const appEnv = resolveAppEnv()
  const cleartext = allowCleartextTraffic(appEnv)
  // Public client vars only — stamped into `extra` so runtime can fall back when
  // Metro inlining of process.env.EXPO_PUBLIC_* is missing (common on EAS if
  // env was unset at bundle time). Never put CLERK_SECRET_KEY here.
  const apiUrl = process.env.EXPO_PUBLIC_API_URL?.trim() ?? ""
  const clerkPublishableKey = process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY?.trim() ?? ""
  if (appEnv === "preview" || appEnv === "production") {
    const validated = validateMobilePublicEnv({ appEnv, apiUrl, clerkPublishableKey })
    if (!validated.ok) {
      const diagnostic = `${validated.code}: ${validated.message}`
      if (apiUrl || clerkPublishableKey || !mayMissPublicEnv()) {
        throw new Error(diagnostic)
      }
      // Expo silences console in --json mode, and stdout is the JSON that EAS parses.
      process.stderr.write(`${diagnostic} Ignored while reading the config. A build without it will stop.\n`)
    }
  } else if (clerkPublishableKey) {
    const decoded = decodeClerkPublishableKey(clerkPublishableKey)
    if ("error" in decoded) {
      throw new Error(`${decoded.error}: EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY is invalid.`)
    }
  }
  const { android: googleMapsAndroidApiKey, ios: googleMapsIosApiKey } = resolveMapsKeys(process.env)
  if (appEnv !== "development") {
    const maps = validateMapsKeys({ android: googleMapsAndroidApiKey, ios: googleMapsIosApiKey })
    if (!maps.ok) throw new Error(`${maps.code}: ${maps.message}`)
  }

  return {
    ...config,
    name: displayName(appEnv),
    slug: "mobile",
    owner: "sikarwar2010",
    // Native only: react-native-maps has no web build. The web product is apps/web (Next.js).
    platforms: ["ios", "android"],
    version: "1.0.0",
    orientation: "portrait",
    icon: "./assets/images/icon.png",
    scheme: "surveyapp",
    userInterfaceStyle: "automatic",
    ios: {
      bundleIdentifier: "com.ringerlabs.surveymobile",
      ...(cleartext
        ? {
            infoPlist: {
              NSAppTransportSecurity: {
                NSAllowsLocalNetworking: true,
              },
            },
          }
        : {}),
    },
    android: {
      package: "com.ringerlabs.surveymobile",
      // Keep next to the plugin below: Expo's default step removes the key from the manifest when this is empty.
      config: {
        googleMaps: {
          apiKey: googleMapsAndroidApiKey || undefined,
        },
      },
      adaptiveIcon: {
        backgroundColor: "#FFFFFF",
        foregroundImage: "./assets/images/android-icon-foreground.png",
        backgroundImage: "./assets/images/android-icon-background.png",
        monochromeImage: "./assets/images/android-icon-monochrome.png",
      },
      predictiveBackGestureEnabled: false,
    },
    plugins: [
      "expo-router",
      "@clerk/expo",
      [
        "expo-splash-screen",
        {
          backgroundColor: "#FFFFFF",
          image: "./assets/logo.png",
          imageWidth: 260,
          android: {
            // Android 12+ clips the splash icon; keep the wide wordmark inside the safe circle.
            imageWidth: 176,
          },
        },
      ],
      "expo-secure-store",
      [
        // Expo's own `ios.config.googleMapsApiKey` adds a CocoaPod that react-native-maps no longer ships.
        "react-native-maps",
        {
          androidGoogleMapsApiKey: googleMapsAndroidApiKey || undefined,
          iosGoogleMapsApiKey: googleMapsIosApiKey || undefined,
        },
      ],
      [
        "expo-location",
        {
          locationWhenInUsePermission: "Survey GPS coordinates are captured at the property location.",
        },
      ],
      [
        "expo-image-picker",
        {
          cameraPermission: "Survey photos document the property for QC review.",
          photosPermission: "Attach existing property photos to a survey.",
          // Surveys only take still photos, so the build must not request RECORD_AUDIO.
          microphonePermission: false,
        },
      ],
      [
        "expo-build-properties",
        {
          android: {
            usesCleartextTraffic: cleartext,
          },
        },
      ],
      "./plugins/with-windows-path-guard",
    ],
    experiments: {
      typedRoutes: true,
      reactCompiler: true,
    },
    extra: {
      ...(typeof config.extra === "object" && config.extra !== null ? config.extra : {}),
      appEnv,
      expoPublic: {
        apiUrl,
        clerkPublishableKey,
        googleMapsAndroidApiKey,
        googleMapsIosApiKey,
      },
      eas: {
        projectId: "53453590-e236-449b-bb48-4a79c575ed2d",
      },
    },
  }
}
