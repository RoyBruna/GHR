import Link from 'next/link';

export const dynamic = 'force-dynamic';

export default function TermsPage() {
  return (
    <main className="min-h-screen bg-[#F8F9FA] px-4 py-10">
      <article className="mx-auto max-w-[760px] rounded-[4px] border border-[#DEE2E6] bg-white p-6 sm:p-8">
        <header className="border-b border-[#E9ECEF] pb-4">
          <p className="font-mono text-[11px] font-bold uppercase tracking-wider text-[#1E3A5F]">
            GHR — Documento Interno
          </p>
          <h1 className="mt-1 text-[20px] font-semibold tracking-tight text-[#111827]">
            Términos de Uso Interno
          </h1>
          <p className="mt-1 text-[12px] text-[#6B7280]">
            Aplicable a todo el personal autorizado del establecimiento (web y aplicación de
            escritorio).
          </p>
        </header>

        <div className="mt-6 space-y-5 text-[13px] leading-relaxed text-[#374151]">
          <section>
            <h2 className="text-[14px] font-semibold text-[#111827]">
              1. Alcance y acceso autorizado
            </h2>
            <p className="mt-1">
              El sistema GHR es una herramienta de uso exclusivamente operativo e interno. No existe
              registro público: todas las cuentas son nominativas, emitidas por el propietario o
              administrador general mediante invitación de un solo uso y con vigencia limitada.
            </p>
          </section>

          <section>
            <h2 className="text-[14px] font-semibold text-[#111827]">
              2. Credenciales y responsabilidad individual
            </h2>
            <p className="mt-1">
              Cada usuario es responsable de la confidencialidad de su contraseña y de bloquear su
              estación de trabajo al ausentarse (atajo <span className="font-mono">Ctrl+L</span> en
              la aplicación de recepción). Queda prohibido compartir credenciales o operar con la
              sesión de otro empleado.
            </p>
          </section>

          <section>
            <h2 className="text-[14px] font-semibold text-[#111827]">
              3. Auditoría e inmutabilidad de registros
            </h2>
            <p className="mt-1">
              Las acciones sensibles —incluyendo accesos, cambios en el roster, aprobaciones o
              rechazos de solicitudes, envío y enmienda de reportes de turno, movimientos de
              reservas y gestión de usuarios— quedan registradas en una bitácora inmutable (
              <span className="font-mono">audit_log</span>) con fecha, hora, actor e IP de origen.
            </p>
          </section>

          <section>
            <h2 className="text-[14px] font-semibold text-[#111827]">
              4. Confidencialidad de la información
            </h2>
            <p className="mt-1">
              La información de huéspedes, tarifas, pagos, incidentes y turnos es estrictamente
              confidencial. Su extracción, captura o divulgación fuera de los flujos operativos
              habilitados por la administración constituye una falta grave.
            </p>
          </section>

          <section>
            <h2 className="text-[14px] font-semibold text-[#111827]">
              5. Disponibilidad y soporte
            </h2>
            <p className="mt-1">
              La administración puede revocar accesos de forma inmediata ante desvinculación,
              incidente de seguridad o mantenimiento preventivo. Ante cualquier anomalía o sospecha
              de acceso indebido, debe notificarse de inmediato al responsable del establecimiento.
            </p>
          </section>
        </div>

        <footer className="mt-8 flex flex-wrap items-center justify-between gap-3 border-t border-[#E9ECEF] pt-4 text-[12px] text-[#4B5563]">
          <div className="flex items-center gap-4">
            <Link href="/login" className="font-medium text-[#1E3A5F] hover:underline">
              Volver al inicio de sesión
            </Link>
            <Link href="/dashboard" className="hover:underline">
              Ir al panel principal
            </Link>
          </div>
          <Link href="/legal/privacy" className="hover:underline">
            Ver Política de Privacidad
          </Link>
        </footer>
      </article>
    </main>
  );
}
