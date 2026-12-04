import { createRoot } from "react-dom/client";
import App from "./App";
import { Capture } from "./glyphs/Capture";
import "./styles.css";

// /?glyphs: the handwriting capture page (write your characters on the iPad)
const page = new URLSearchParams(location.search).has("glyphs") ? <Capture /> : <App />;
createRoot(document.getElementById("root")!).render(page);
