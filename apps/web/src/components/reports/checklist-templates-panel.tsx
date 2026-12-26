'use client';

import type { ChecklistTemplateDto, WorkAreaDto } from '@ghr/shared';
import { Button, FormField, Input, Panel, Select } from '@ghr/ui';
import { type SyntheticEvent, useCallback, useEffect, useState } from 'react';
import { apiRequest, ClientApiError } from '@/lib/http/client-api';

interface ChecklistTemplatesPanelProps {
  areas: WorkAreaDto[];
}

interface EditableItem {
  label: string;
  isRequired: boolean;
}

export function ChecklistTemplatesPanel({ areas }: ChecklistTemplatesPanelProps) {
  const [templates, setTemplates] = useState<ChecklistTemplateDto[]>([]);
  const [selectedAreaId, setSelectedAreaId] = useState(areas[0]?.id ?? '');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [items, setItems] = useState<EditableItem[]>([{ label: '', isRequired: true }]);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadTemplates = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ templates: ChecklistTemplateDto[] }>('/api/v1/checklists');
      setTemplates(res.templates);
    } catch (err: unknown) {
      setError(
        err instanceof ClientApiError ? err.message : 'No se pudieron cargar las plantillas.',
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadTemplates();
  }, [loadTemplates]);

  useEffect(() => {
    const existing = templates.find((t) => t.areaId === selectedAreaId);
    const areaName = areas.find((a) => a.id === selectedAreaId)?.name ?? 'Área';
    if (existing) {
      setName(existing.name);
      setDescription(existing.description ?? '');
      setItems(existing.items.map((i) => ({ label: i.label, isRequired: i.isRequired })));
    } else {
      setName(`Cierre de turno — ${areaName}`);
      setDescription('');
      setItems([{ label: '', isRequired: true }]);
    }
    setNotice(null);
    setError(null);
  }, [selectedAreaId, templates, areas]);

  async function handleSave(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedAreaId) return;

    const cleanedItems = items
      .map((i, idx) => ({ label: i.label.trim(), isRequired: i.isRequired, sortOrder: idx }))
      .filter((i) => i.label.length >= 2);

    if (cleanedItems.length === 0) {
      setError('Agregá al menos un ítem válido (mínimo 2 caracteres).');
      return;
    }

    setError(null);
    setNotice(null);
    setSaving(true);
    try {
      await apiRequest(`/api/v1/checklists/${selectedAreaId}`, {
        method: 'PUT',
        body: {
          name,
          description: description.trim() || null,
          items: cleanedItems,
        },
      });
      await loadTemplates();
      setNotice('Plantilla guardada. Los reportes ya enviados mantienen su snapshot histórico.');
    } catch (err: unknown) {
      setError(err instanceof ClientApiError ? err.message : 'No se pudo guardar la plantilla.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Panel
      title="Plantillas de checklist por área"
      description="Definí los controles obligatorios y opcionales que verá cada área al cerrar su turno."
    >
      {loading ? (
        <p className="py-6 text-center text-[13px] text-[#6B7280]">Cargando plantillas...</p>
      ) : (
        <form
          onSubmit={(e) => {
            void handleSave(e);
          }}
          className="space-y-4"
        >
          {error && (
            <div
              role="alert"
              className="rounded-[4px] border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-[12px] text-[#991B1B]"
            >
              {error}
            </div>
          )}
          {notice && (
            <div
              role="status"
              className="rounded-[4px] border border-[#BBF7D0] bg-[#F0FDF4] px-3 py-2 text-[12px] text-[#15803D]"
            >
              {notice}
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <FormField id="tpl-area" label="Área" required>
              <Select
                id="tpl-area"
                value={selectedAreaId}
                onChange={(e) => setSelectedAreaId(e.target.value)}
              >
                {areas.map((area) => (
                  <option key={area.id} value={area.id}>
                    {area.name}
                  </option>
                ))}
              </Select>
            </FormField>

            <FormField id="tpl-name" label="Nombre de la plantilla" required>
              <Input
                id="tpl-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
            </FormField>
          </div>

          <FormField id="tpl-desc" label="Descripción">
            <Input
              id="tpl-desc"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Instrucciones breves para el cierre del área."
            />
          </FormField>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <p className="text-[12px] font-semibold text-[#374151]">Ítems del checklist</p>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setItems((prev) => [...prev, { label: '', isRequired: true }])}
              >
                Agregar ítem
              </Button>
            </div>

            {items.map((item, idx) => (
              <div
                key={idx}
                className="flex flex-wrap items-center gap-2 rounded-[4px] border border-[#DEE2E6] bg-[#F8F9FA] p-2"
              >
                <span className="w-6 font-mono text-[11px] text-[#6B7280]">{idx + 1}.</span>
                <Input
                  aria-label={`Texto del ítem ${idx + 1}`}
                  value={item.label}
                  onChange={(e) =>
                    setItems((prev) =>
                      prev.map((curr, i) =>
                        i === idx ? { ...curr, label: e.target.value } : curr,
                      ),
                    )
                  }
                  placeholder="Ej. Caja cerrada y arqueada"
                  className="min-w-[220px] flex-1"
                />
                <label className="flex items-center gap-1.5 text-[12px] text-[#374151]">
                  <input
                    type="checkbox"
                    checked={item.isRequired}
                    onChange={(e) =>
                      setItems((prev) =>
                        prev.map((curr, i) =>
                          i === idx ? { ...curr, isRequired: e.target.checked } : curr,
                        ),
                      )
                    }
                  />
                  Obligatorio
                </label>
                {items.length > 1 && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))}
                  >
                    Quitar
                  </Button>
                )}
              </div>
            ))}
          </div>

          <div className="flex justify-end border-t border-[#E9ECEF] pt-3">
            <Button type="submit" loading={saving}>
              Guardar nueva versión
            </Button>
          </div>
        </form>
      )}
    </Panel>
  );
}
