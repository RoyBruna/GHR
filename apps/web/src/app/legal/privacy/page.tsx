import Link from 'next/link';

export const dynamic = 'force-dynamic';

export default function PrivacyPage() {
  return (
    <main className="min-h-screen bg-[#F8F9FA] px-4 py-10">
      <article className="mx-auto max-w-[760px] rounded-[4px] border border-[#DEE2E6] bg-white p-6 sm:p-8">
        <header className="border-b border-[#E9ECEF] pb-4">
          <p className="font-mono text-[11px] font-bold uppercase tracking-wider text-[#1E3A5F]">
            GHR — Protección de Datos
          </p>
          <h1 className="mt-1 text-[20px] font-semibold tracking-tight text-[#111827]">
            Política de Privacidad y Protección de Datos
          </h1>
          <p className="mt-1 text-[12px] text-[#6B7280]">
            Lineamientos de tratamiento de datos personales del personal y de los huéspedes del
            establecimiento.
          </p>
        </header>

        <div className="mt-6 space-y-5 text-[13px] leading-relaxed text-[#374151]">
          <section>
            <h2 className="text-[14px] font-semibold text-[#111827]">1. Datos que se tratan</h2>
            <p className="mt-1">
              El sistema almacena únicamente los datos necesarios para la operación hotelera:
              identificación y rol de empleados, planificación de turnos, solicitudes internas,
              reportes de fin de turno y registros de estadía de huéspedes (nombre, documento o
              pasaporte, nacionalidad, contacto y estado de pago).
            </p>
          </section>

          <section>
            <h2 className="text-[14px] font-semibold text-[#111827]">2. Minimización de datos</h2>
            <p className="mt-1">
              GHR no almacena números completos de tarjetas de débito ni crédito (PAN), códigos de
              seguridad (CVV) ni credenciales bancarias. Solo se registra el método de pago, el
              estado, el importe y una referencia operativa no sensible.
            </p>
          </section>

          <section>
            <h2 className="text-[14px] font-semibold text-[#111827]">
              3. Medidas técnicas de seguridad
            </h2>
            <p className="mt-1">
              Toda comunicación se realiza cifrada en tránsito mediante HTTPS/TLS y los datos
              almacenados permanecen cifrados en reposo en infraestructura gestionada (PostgreSQL y
              almacenamiento privado de adjuntos con URLs firmadas temporales). El acceso a cada
              registro está restringido por roles (RBAC) y políticas de aislamiento en base de datos
              (Row Level Security).
            </p>
          </section>

          <section>
            <h2 className="text-[14px] font-semibold text-[#111827]">
              4. Retención y derecho de supresión
            </h2>
            <p className="mt-1">
              Los datos personales de huéspedes se conservan únicamente durante el plazo de
              retención configurable por la administración y los requerimientos legales aplicables.
              El propietario dispone de un procedimiento auditado de anonimización (previa
              confirmación de contraseña) para atender solicitudes de supresión o derecho al olvido
              sin comprometer la integridad contable histórica.
            </p>
          </section>

          <section>
            <h2 className="text-[14px] font-semibold text-[#111827]">5. Contacto interno</h2>
            <p className="mt-1">
              Las consultas sobre acceso, rectificación o eliminación de datos personales deben
              canalizarse directamente con la administración general del hotel.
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
          <Link href="/legal/terms" className="hover:underline">
            Ver Términos de Uso Interno
          </Link>
        </footer>
      </article>
    </main>
  );
}
