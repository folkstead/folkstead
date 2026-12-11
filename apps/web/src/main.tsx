import { RouterProvider } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { startDisplayMode } from "./display-mode";
import { router } from "./router";
import "./styles.css";

startDisplayMode();

const container = document.getElementById("root");
if (!container) throw new Error("The application root is missing");

createRoot(container).render(<StrictMode><RouterProvider router={router} /></StrictMode>);
