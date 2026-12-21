type AssetsPageModule = typeof import("@/pages/Assets");

let assetsPageModule: AssetsPageModule | null = null;
let assetsPagePromise: Promise<AssetsPageModule> | null = null;

/** 若资产页模块已预加载完成则同步返回，路由切换时跳过 Suspense 闪烁。 */
export function getLoadedAssetsPage(): AssetsPageModule | null {
  return assetsPageModule;
}

/** 路由加载与首页预取共用同一个 Promise；失败后允许下一次重新加载。 */
export function loadAssetsPage(): Promise<AssetsPageModule> {
  if (assetsPageModule) return Promise.resolve(assetsPageModule);
  assetsPagePromise ??= import("@/pages/Assets")
    .then((mod) => {
      assetsPageModule = mod;
      return mod;
    })
    .catch((error) => {
      assetsPagePromise = null;
      throw error;
    });
  return assetsPagePromise;
}

export function preloadAssetsPage() {
  void loadAssetsPage().catch(() => {
    // 预取失败不影响当前页面；真正进入路由时 loadAssetsPage 会重新尝试。
  });
}
