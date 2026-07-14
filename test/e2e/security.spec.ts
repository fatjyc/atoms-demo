import { expect, test } from "@playwright/test";
import { createCompletedProjectViaApi, uniqueAccount } from "./helpers";

test("Cookie、安全响应头、私有投影和预览隔离符合边界", async ({ page }) => {
    const account = uniqueAccount("security");
    const registerResponse = await page.request.post("/api/auth/register", { data: account });
    expect(registerResponse.status()).toBe(201);
    const cookie = registerResponse.headers()["set-cookie"];
    expect(cookie).toContain("HttpOnly");
    expect(cookie.toLowerCase()).toContain("samesite=lax");
    expect(cookie).not.toContain(account.password);
    expect(registerResponse.headers()["x-content-type-options"]).toBe("nosniff");
    expect(registerResponse.headers()["permissions-policy"]).toContain("camera=()");

    await page.goto("/");
    const { project } = await createCompletedProjectViaApi(page);
    const stateResponse = await page.request.get(`/api/projects/${project.id}`);
    const stateText = await stateResponse.text();
    expect(stateText).not.toContain("passwordHash");
    expect(stateText).not.toContain("tokenHash");
    expect(stateText).not.toContain("API_KEY");

    await page.goto(`/projects/${project.id}`);
    const iframe = page.locator(".sandpack-stage iframe");
    await expect(iframe).toBeVisible();
    const isolation = await iframe.evaluate((element) => {
        const frame = element as HTMLIFrameElement;
        const src = frame.src ? new URL(frame.src, location.href) : null;
        return { sandbox: frame.getAttribute("sandbox") ?? "", separateOrigin: Boolean(src && src.origin !== location.origin) };
    });
    expect(isolation.separateOrigin || !isolation.sandbox.includes("allow-same-origin")).toBe(true);
});
