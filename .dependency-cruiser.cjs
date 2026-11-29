/** @type {import("dependency-cruiser").IConfiguration} */
module.exports = {
  forbidden: [
    {
      name: "no-circular",
      severity: "error",
      from: {},
      to: { circular: true },
    },
    {
      name: "hexagon-is-sealed",
      comment:
        "app/ and domain/ import nothing outside src/module: no node:*, no adapter, no SDK; a library only through the kernel's domain/libs/.",
      severity: "error",
      from: {
        path: "^src/module/[^/]+/(app|domain)/",
        pathNot: "^src/module/shared/domain/libs/",
      },
      to: { pathNot: "^src/module/" },
    },
    {
      name: "app-never-reaches-an-adapter",
      severity: "error",
      from: { path: "^src/module/[^/]+/app/" },
      to: { path: "^src/module/[^/]+/(infra/|presentation/|infra\\.ts$|main\\.ts$)" },
    },
    {
      name: "a-library-is-reached-through-a-lib",
      comment: "A library is imported only by a domain/libs/ wrapper of the kernel.",
      severity: "error",
      from: {
        path: "^src/module/[^/]+/(app|domain)/",
        pathNot: "^src/module/shared/domain/libs/",
      },
      to: { dependencyTypes: ["npm", "npm-dev", "npm-optional", "npm-peer", "core"] },
    },
    {
      name: "zod-is-reached-through-the-kernel-validator",
      severity: "error",
      from: {
        path: "^src/module/",
        pathNot: "^src/module/shared/domain/libs/validator\\.lib\\.ts$",
      },
      to: { path: "node_modules/zod/" },
    },
    {
      name: "domain-imports-domain-only",
      severity: "error",
      from: { path: "^src/module/[^/]+/domain/", pathNot: "^src/module/shared/domain/libs/" },
      to: { path: "^src/module/", pathNot: "^src/module/[^/]+/domain/" },
    },
    {
      name: "domain-and-services-never-reach-driver-ports",
      severity: "error",
      from: { path: "^src/module/[^/]+/(domain|app/services)/" },
      to: { path: "^src/module/[^/]+/app/port/in/" },
    },
    {
      name: "dtos-are-zod-only",
      severity: "error",
      from: {
        path: "^src/module/[^/]+/app/port/in/([^/]+\\.dto\\.ts|dto\\.schema\\.ts|index\\.ts)$",
      },
      to: {
        path: "^src/module/",
        pathNot: [
          "^src/module/[^/]+/app/port/in/[^/]+\\.dto\\.ts$",
          "^src/module/shared/app/port/in/(index|dto\\.schema)\\.ts$",
          "^src/module/shared/domain/libs/validator\\.lib\\.ts$",
        ],
      },
    },
    {
      name: "presentation-reaches-driver-ports-only",
      severity: "error",
      from: { path: "^src/module/([^/]+)/presentation/" },
      to: {
        path: "^src/module/",
        pathNot: [
          "^src/module/$1/app/port/in/",
          "^src/module/shared/app/port/in/",
          "^src/module/$1/presentation/",
        ],
      },
    },
    {
      name: "infra-reaches-driven-ports-only",
      severity: "error",
      from: { path: "^src/module/([^/]+)/infra/" },
      to: {
        path: "^src/module/",
        pathNot: [
          "^src/module/$1/app/port/out/",
          "^src/module/shared/app/port/out/",
          "^src/module/$1/infra/",
        ],
      },
    },
    {
      name: "shared-imports-no-module",
      severity: "error",
      from: { path: "^src/module/shared/" },
      to: { path: "^src/module/", pathNot: "^src/module/shared/" },
    },
    {
      name: "mocks-stand-alone",
      comment: "A mocked source system knows no other module, and no module but tests knows it.",
      severity: "error",
      from: { path: "^src/module/(mock-sales|mock-service-system)/" },
      to: { path: "^src/module/", pathNot: "^src/module/$1/" },
    },
    {
      name: "only-tests-reach-the-mocks",
      severity: "error",
      from: {
        path: "^src/module/",
        pathNot: ["^src/module/(mock-sales|mock-service-system)/", "^src/module/[^/]+/tests/"],
      },
      to: { path: "^src/module/(mock-sales|mock-service-system)/" },
    },
  ],
  options: {
    doNotFollow: { path: "node_modules" },
    exclude: { path: "^(dist|src/[^/]+/(dist|node_modules))/" },
    tsPreCompilationDeps: true,
    tsConfig: { fileName: "tsconfig.json" },
  },
};
