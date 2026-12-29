import { Redirect } from "expo-router"

/** The tab opens the full-screen form. This only catches a direct link to the tab itself. */
export default function NewSurveyTab() {
  return <Redirect href="/(app)/surveys/new" />
}
