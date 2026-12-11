# Website access status

## December 8, 2026 (Pacific time)

- Earlier checks showed that a signed-out visit to [nulladit.org](https://nulladit.org/) redirected to Cloudflare Access and displayed an email field and **Send login code**.
- At about 5:40 p.m., repeated signed-out visits loaded the homepage directly without the email prompt. Code delivery, tester sign-in, and allowlist enforcement remain unverified.
- The site owner reported that the website Access application was removed and requested that the email sign-in gate be reinstated. A signed-out check at about 9:35 p.m. still loaded the homepage directly.
- At about 11:38 p.m., the homepage again redirected signed-out visitors to Cloudflare Access and displayed **Send login code**. Code delivery, tester sign-in, and allowlist enforcement remain unverified.

## December 11, 2026 (Pacific time)

- The website still redirects signed-out visitors to the Cloudflare Access email prompt. The node health URL returned HTTP 200 as published and HTTP 404 with the tested query parameter. Tester code delivery, sign-in, and allowlist checks remain pending.
