# Embedded captcha (3497)

The standalone /captcha route is a utility, not a product visit. Do not emit captcha_page or initialize PostHog there. On SPA entry suppress events and clear view deduplication, not identity. Ordinary login and registration retain their own page views.

Bridge v1 echoes the app-injected random request ID on captcha_ready (SDK instance), captcha (business credential), or captcha_error (unavailable). Without context retain the original unversioned payload. The app alone records lifecycle events. Never log raw bridge messages or pass user identifiers on the URL.

Redacted example: {"type":"captcha_ready","version":1,"captcha_request_id":"R1"}
