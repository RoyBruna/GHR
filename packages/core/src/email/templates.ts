export interface RenderedEmailTemplate {
  template: string;
  subject: string;
  html: string;
  text: string;
}

export function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function wrapLayout(title: string, bodyHtml: string): string {
  return `<!doctype html>
<html lang="es">
  <body style="margin:0;padding:24px;background:#F8F9FA;font-family:Inter,Arial,sans-serif;color:#111827;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;margin:0 auto;background:#FFFFFF;border:1px solid #DEE2E6;border-radius:4px;">
      <tr>
        <td style="padding:18px 24px;border-bottom:1px solid #E9ECEF;">
          <div style="font-family:monospace;font-size:11px;font-weight:700;letter-spacing:0.08em;color:#1E3A5F;">GHR</div>
          <h1 style="margin:4px 0 0 0;font-size:17px;font-weight:600;color:#111827;">${escapeHtml(title)}</h1>
        </td>
      </tr>
      <tr>
        <td style="padding:20px 24px;font-size:13px;line-height:1.55;color:#374151;">
          ${bodyHtml}
        </td>
      </tr>
      <tr>
        <td style="padding:14px 24px;border-top:1px solid #E9ECEF;font-size:11px;color:#6B7280;">
          Mensaje automático de uso interno. No respondas a este correo.
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

export function buildInvitationEmail(input: {
  hotelName: string;
  fullName: string;
  actionUrl: string;
  expiresLabel: string;
}): RenderedEmailTemplate {
  const safeName = escapeHtml(input.fullName);
  const safeHotel = escapeHtml(input.hotelName);
  const safeUrl = escapeHtml(input.actionUrl);
  const safeExp = escapeHtml(input.expiresLabel);
  const subject = `Invitación de acceso — ${input.hotelName}`;

  const html = wrapLayout(
    `Tu cuenta en ${input.hotelName}`,
    `<p>Hola ${safeName},</p>
     <p>La administración de ${safeHotel} te habilitó una cuenta interna en GHR. Activá tu acceso con el siguiente enlace de un solo uso (vigente hasta ${safeExp}):</p>
     <p style="margin:18px 0;">
       <a href="${safeUrl}" style="display:inline-block;padding:9px 14px;background:#1E3A5F;color:#FFFFFF;text-decoration:none;border-radius:4px;font-weight:600;">Activar mi cuenta</a>
     </p>
     <p style="font-size:12px;color:#6B7280;">Si no esperabas este mensaje, comunicate con administración.</p>`,
  );

  const text = `Hola ${input.fullName},\n\nLa administración de ${input.hotelName} te habilitó una cuenta interna en GHR.\nActivá tu acceso (válido hasta ${input.expiresLabel}): ${input.actionUrl}\n`;
  return { template: 'invitation', subject, html, text };
}

export function buildPasswordResetEmail(input: {
  hotelName: string;
  fullName: string;
  actionUrl: string;
  expiresLabel: string;
}): RenderedEmailTemplate {
  const safeName = escapeHtml(input.fullName);
  const safeUrl = escapeHtml(input.actionUrl);
  const safeExp = escapeHtml(input.expiresLabel);
  const subject = `Recuperación de contraseña — ${input.hotelName}`;

  const html = wrapLayout(
    'Restablecé tu contraseña',
    `<p>Hola ${safeName},</p>
     <p>Se generó un enlace de un solo uso para definir una nueva contraseña en GHR (vigente hasta ${safeExp}):</p>
     <p style="margin:18px 0;">
       <a href="${safeUrl}" style="display:inline-block;padding:9px 14px;background:#1E3A5F;color:#FFFFFF;text-decoration:none;border-radius:4px;font-weight:600;">Definir nueva contraseña</a>
     </p>
     <p style="font-size:12px;color:#6B7280;">Si no solicitaste este cambio, avisá de inmediato a administración.</p>`,
  );

  const text = `Hola ${input.fullName},\n\nSe generó un enlace de un solo uso para restablecer tu contraseña en ${input.hotelName} (válido hasta ${input.expiresLabel}): ${input.actionUrl}\n`;
  return { template: 'password_reset', subject, html, text };
}

export function buildShiftRequestReviewedEmail(input: {
  hotelName: string;
  fullName: string;
  requestTypeLabel: string;
  approved: boolean;
  reviewerName: string;
  comment?: string | null;
}): RenderedEmailTemplate {
  const statusText = input.approved ? 'aprobada' : 'rechazada';
  const subject = `Solicitud ${statusText}: ${input.requestTypeLabel}`;
  const commentHtml = input.comment
    ? `<p style="padding:10px 12px;background:#F8F9FA;border:1px solid #DEE2E6;border-radius:4px;"><strong>Comentario:</strong> ${escapeHtml(input.comment)}</p>`
    : '';

  const html = wrapLayout(
    `Tu solicitud fue ${statusText}`,
    `<p>Hola ${escapeHtml(input.fullName)},</p>
     <p>Tu solicitud de <strong>${escapeHtml(input.requestTypeLabel)}</strong> en ${escapeHtml(input.hotelName)} fue <strong>${statusText}</strong> por ${escapeHtml(input.reviewerName)}.</p>
     ${commentHtml}
     <p style="font-size:12px;color:#6B7280;">Ingresá a GHR para consultar el historial actualizado.</p>`,
  );

  const text = `Hola ${input.fullName},\n\nTu solicitud de ${input.requestTypeLabel} en ${input.hotelName} fue ${statusText} por ${input.reviewerName}.${input.comment ? `\nComentario: ${input.comment}` : ''}\n`;
  return { template: 'request_reviewed', subject, html, text };
}

export function buildTestEmail(hotelName: string): RenderedEmailTemplate {
  const subject = `Prueba de notificaciones — ${hotelName}`;
  const html = wrapLayout(
    'Conexión SMTP/API verificada',
    `<p>Este es un correo de prueba enviado desde la configuración de <strong>${escapeHtml(hotelName)}</strong>.</p>
     <p>El proveedor de correo transaccional está respondiendo correctamente.</p>`,
  );
  const text = `Prueba de notificaciones verificada desde ${hotelName}.\n`;
  return { template: 'test', subject, html, text };
}
