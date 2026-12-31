declare module "next/dist/shared/lib/server-reference-info.js" {
  export const SERVER_REFERENCE_ID_LENGTH: number
  export function mightBeServerReferenceId(id: string): boolean
}
