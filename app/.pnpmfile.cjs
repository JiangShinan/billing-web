// typescript-eslint 8 需要 TypeScript 的 JS API（<6.1）；TypeScript 7（Go 原生版）没有这个 API。
// 让 typescript-eslint 相关包自带 typescript@6.0.3 解析代码，项目的类型检查仍用 TypeScript 7（tsc -b）。
// 等 typescript-eslint 支持 TS 7 后删除本文件。
const TS_FOR_LINT = '6.0.3';
const LINT_PKGS = /^(typescript-eslint|@typescript-eslint\/.+|ts-api-utils)$/;
module.exports = {
  hooks: {
    readPackage(pkg) {
      if (LINT_PKGS.test(pkg.name) && pkg.peerDependencies?.typescript) {
        delete pkg.peerDependencies.typescript;
        if (pkg.peerDependenciesMeta) delete pkg.peerDependenciesMeta.typescript;
        pkg.dependencies = { ...pkg.dependencies, typescript: TS_FOR_LINT };
      }
      return pkg;
    },
  },
};
