export const PRO_FEATURES = {
  cloudSync: "cloudSync",
  advancedExport: "advancedExport",
  autoSnooze: "autoSnooze"
};

const EXTENSIONPAY_PRODUCT_ID = "smart-tab-memory";
let extensionPayClient;

export async function getProStatus() {
  const client = getExtensionPayClient();

  if (!client) {
    return createLockedStatus("ExtensionPay is not configured yet.");
  }

  try {
    const user = await client.getUser();
    const isPro = Boolean(user?.paid);

    return {
      isPro,
      email: user?.email || "",
      source: "extensionpay",
      reason: isPro ? "" : "Upgrade to unlock Pro features."
    };
  } catch {
    return createLockedStatus("Could not verify Pro status.");
  }
}

export async function openUpgradePage() {
  const client = getExtensionPayClient();

  if (!client) {
    throw new Error("ExtensionPay is not configured yet.");
  }

  await client.openPaymentPage();
}

export async function requirePro(feature) {
  const status = await getProStatus();

  if (!status.isPro) {
    throw new Error(getUpgradeMessage(feature));
  }

  return status;
}

export function getUpgradeMessage(feature) {
  const featureNames = {
    [PRO_FEATURES.cloudSync]: "Cloud sync",
    [PRO_FEATURES.advancedExport]: "Markdown and CSV export",
    [PRO_FEATURES.autoSnooze]: "Auto-snooze"
  };

  return `${featureNames[feature] || "This feature"} is available with Smart Tab Memory Pro.`;
}

function getExtensionPayClient() {
  if (extensionPayClient) {
    return extensionPayClient;
  }

  if (typeof globalThis.ExtPay !== "function") {
    return null;
  }

  extensionPayClient = globalThis.ExtPay(EXTENSIONPAY_PRODUCT_ID);
  extensionPayClient.startBackground?.();
  return extensionPayClient;
}

function createLockedStatus(reason) {
  return {
    isPro: false,
    email: "",
    source: "locked",
    reason
  };
}
