import path from "path";

const SERVER_PATHS = /^\/(api|health|socket\.io)(\/|$)/;

export function servesIndex(urlPath: string): boolean {
  return !SERVER_PATHS.test(urlPath) && path.posix.extname(urlPath) === "";
}

