import Script from "next/script";

export function ClarityAnalytics() {
  const projectId = process.env.CLARITY_PROJECT_ID?.trim();
  if (!projectId || !/^[a-z0-9]+$/i.test(projectId)) return null;

  return (
    <Script id="microsoft-clarity" strategy="afterInteractive">
      {`
        (() => {
          if (window.location.hostname !== "igfollowerexporter.com" || window.clarity) return;

          window.clarity = function () {
            (window.clarity.q = window.clarity.q || []).push(arguments);
          };
          window.clarity("consentv2", { ad_Storage: "denied", analytics_Storage: "denied" });

          const script = document.createElement("script");
          script.async = true;
          script.src = ${JSON.stringify(`https://www.clarity.ms/tag/${projectId}`)};
          document.head.appendChild(script);
        })();
      `}
    </Script>
  );
}
