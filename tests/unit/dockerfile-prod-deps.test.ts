import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

describe("runtime container dependencies", () => {
  it("pins pg and prisma in production dependencies rather than devDependencies", () => {
    const pkg = JSON.parse(
      fs.readFileSync(path.join(process.cwd(), "package.json"), "utf8"),
    ) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };

    expect(pkg.dependencies?.pg).toBe("8.23.1");
    expect(pkg.dependencies?.prisma).toBe("7.10.1");
    expect(pkg.devDependencies?.pg).toBeUndefined();
    expect(pkg.devDependencies?.prisma).toBeUndefined();
  });

  it("installs prod-only dependencies and copies them into the runtime stage", () => {
    const dockerfile = fs.readFileSync(
      path.join(process.cwd(), "Dockerfile"),
      "utf8",
    );

    expect(dockerfile).toMatch(
      /FROM base AS prod-dependencies[\s\S]*?pnpm install --prod --frozen-lockfile[\s\S]*?pnpm exec prisma --version/,
    );
    expect(dockerfile).toMatch(
      /FROM base AS runtime[\s\S]*?COPY --from=prod-dependencies --chown=node:node \/app\/node_modules \.\/node_modules/,
    );
    expect(dockerfile).toMatch(
      /FROM base AS runtime[\s\S]*?COPY --from=prod-dependencies --chown=node:node \/app\/package\.json \/app\/pnpm-lock\.yaml \.\//,
    );
    expect(dockerfile).not.toMatch(
      /FROM base AS runtime[\s\S]*?COPY --from=dependencies[^\n]*node_modules/,
    );
  });
});
