import { QueryClient } from "@tanstack/react-query";
import { createRootRoute } from "@tanstack/react-router";

import { openPage } from "~/web/testing/page.fixture";

import { DeployView } from "./DeployView";

const client = new QueryClient({
  defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
});

const root = createRootRoute({ component: DeployView });

await openPage(root, { client });
