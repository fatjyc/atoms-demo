import { getGuardrailConfig, matchesRegistrationEmailPattern, normalizeRegistrationEmail } from "./config";
import { GuardrailError } from "./errors";

export function assertRegistrationAllowed(email: string): void {
    const config = getGuardrailConfig();
    if (!config.registrationValid) {
        console.error("Guardrail registration configuration is invalid");
        throw new GuardrailError("guardrail_configuration_invalid", "注册配置暂不可用，请联系维护者", 503);
    }
    if (config.registrationMode === "closed") {
        throw new GuardrailError("registration_closed", "当前暂不开放新注册，请使用已有账号登录", 403);
    }
    const normalizedEmail = normalizeRegistrationEmail(email);
    const allowedByPattern = config.registrationAllowedEmailPatterns.some((pattern) => matchesRegistrationEmailPattern(normalizedEmail, pattern));
    if (config.registrationMode === "allowlist" && !config.registrationAllowedEmails.has(normalizedEmail) && !allowedByPattern) {
        throw new GuardrailError("registration_not_allowed", "该邮箱暂未获得体验资格", 403);
    }
}
