"use client"

import { useUnsavedChangesWarning } from "@/hooks/use-unsaved-changes-warning"
import type { QcSurveyFloorEditable, QcSurveyRentalEditable } from "@/lib/api/types"
import { useI18n } from "@/lib/i18n/i18n-provider"
import { Button } from "@workspace/ui/components/button"
import { Input } from "@workspace/ui/components/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@workspace/ui/components/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@workspace/ui/components/table"
import { monthlyRentError, summarizeRecordedRents, tenantNameError } from "@workspace/validation"
import { Pencil, Plus, Trash2 } from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"

type RentalForm = {
  tenantName: string
  monthlyRent: string
  rentedPortion: string
  floorId: string
  tenantMobile: string
  tenancyStartDate: string
  remarks: string
}

const emptyForm = (): RentalForm => ({
  tenantName: "",
  monthlyRent: "",
  rentedPortion: "",
  floorId: "",
  tenantMobile: "",
  tenancyStartDate: "",
  remarks: "",
})

function formFromRental(rental: QcSurveyRentalEditable): RentalForm {
  return {
    tenantName: rental.tenantName,
    monthlyRent: rental.monthlyRent ?? "",
    rentedPortion: rental.rentedPortion ?? "",
    floorId: rental.floorId ?? "",
    tenantMobile: rental.tenantMobile ?? "",
    tenancyStartDate: rental.tenancyStartDate?.slice(0, 10) ?? "",
    remarks: rental.remarks ?? "",
  }
}

export function QcRentalEditor({
  editMode,
  rentals,
  floors = [],
  onChange,
}: {
  editMode: boolean
  rentals: QcSurveyRentalEditable[]
  floors?: Array<Pick<QcSurveyFloorEditable, "id" | "floorPosition">>
  onChange: (next: QcSurveyRentalEditable[]) => void
}) {
  const { t } = useI18n()
  const [editingIndex, setEditingIndex] = useState<number | null>(null)
  const [adding, setAdding] = useState(false)
  const [form, setForm] = useState<RentalForm>(emptyForm)
  const totals = summarizeRecordedRents(rentals.map((row) => row.monthlyRent))
  useUnsavedChangesWarning(editMode && (adding || editingIndex !== null))

  const cancel = () => {
    setAdding(false)
    setEditingIndex(null)
    setForm(emptyForm())
  }

  const save = () => {
    const nameError = tenantNameError(form.tenantName)
    if (nameError) {
      toast.error(t(nameError))
      return
    }
    const rentError = monthlyRentError(form.monthlyRent)
    if (rentError) {
      toast.error(t(rentError))
      return
    }
    const next: QcSurveyRentalEditable = {
      ...(editingIndex != null ? rentals[editingIndex] : {}),
      tenantName: form.tenantName.trim(),
      monthlyRent: form.monthlyRent.trim() || null,
      rentedPortion: form.rentedPortion.trim() || null,
      floorId: form.floorId.trim() || null,
      tenantMobile: form.tenantMobile.trim() || null,
      tenancyStartDate: form.tenancyStartDate.trim() || null,
      remarks: form.remarks.trim() || null,
    }
    if (adding) onChange([...rentals, next])
    else if (editingIndex != null) onChange(rentals.map((row, i) => (i === editingIndex ? next : row)))
    cancel()
  }

  return (
    <div className="space-y-3">
      <div className="overflow-x-auto rounded-xl border border-white/30 dark:border-white/10">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t("Tenant / Renter")}</TableHead>
              <TableHead>{t("Monthly Rent")}</TableHead>
              <TableHead>Portion</TableHead>
              <TableHead>Mobile</TableHead>
              {editMode ? <TableHead className="w-24">Actions</TableHead> : null}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rentals.length ? (
              rentals.map((row, index) => (
                <TableRow key={row.id ?? `new-${index}`}>
                  <TableCell>{row.tenantName}</TableCell>
                  <TableCell>{row.monthlyRent ? `₹${row.monthlyRent}` : t("Not disclosed")}</TableCell>
                  <TableCell>{row.rentedPortion ?? "—"}</TableCell>
                  <TableCell>{row.tenantMobile ?? "—"}</TableCell>
                  {editMode ? (
                    <TableCell>
                      <div className="flex gap-1">
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          aria-label={`Edit tenant ${row.tenantName}`}
                          onClick={() => {
                            setAdding(false)
                            setEditingIndex(index)
                            setForm(formFromRental(row))
                          }}
                        >
                          <Pencil className="size-3.5" />
                        </Button>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          aria-label={`Remove tenant ${row.tenantName}`}
                          onClick={() => onChange(rentals.filter((_, i) => i !== index))}
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      </div>
                    </TableCell>
                  ) : null}
                </TableRow>
              ))
            ) : (
              <TableRow>
                <TableCell colSpan={editMode ? 5 : 4} className="text-center text-muted-foreground">
                  {t("No tenant records.")}
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>

      <p className="text-sm text-muted-foreground">
        {totals.monthlyTotal
          ? `${totals.partial ? "Known recorded" : "Total recorded"} monthly rent ₹${totals.monthlyTotal} · annualized ₹${totals.annualizedTotal}`
          : "No monthly rent amounts recorded."}
      </p>

      {editMode && (adding || editingIndex != null) ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <Input
            aria-label={t("Tenant Name")}
            placeholder={t("Tenant Name")}
            value={form.tenantName}
            onChange={(e) => setForm({ ...form, tenantName: e.target.value })}
          />
          <Input
            aria-label={t("Monthly Rent")}
            placeholder={`${t("Monthly Rent")} (INR)`}
            value={form.monthlyRent}
            onChange={(e) => setForm({ ...form, monthlyRent: e.target.value })}
          />
          <Input
            aria-label="Rented portion"
            placeholder="Rented portion"
            value={form.rentedPortion}
            onChange={(e) => setForm({ ...form, rentedPortion: e.target.value })}
          />
          <Select
            value={form.floorId || "none"}
            onValueChange={(value) => setForm({ ...form, floorId: value === "none" ? "" : value })}
          >
            <SelectTrigger aria-label="Floor or unit reference">
              <SelectValue placeholder="Floor or unit (optional)" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="none">No floor reference</SelectItem>
              {floors.map((floor) => (
                <SelectItem key={floor.id} value={floor.id}>
                  {floor.floorPosition.replaceAll("_", " ")}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Input
            aria-label="Tenant mobile"
            placeholder="Tenant mobile"
            value={form.tenantMobile}
            onChange={(e) => setForm({ ...form, tenantMobile: e.target.value })}
          />
          <Input
            aria-label="Tenancy start date"
            type="date"
            value={form.tenancyStartDate}
            onChange={(e) => setForm({ ...form, tenancyStartDate: e.target.value })}
          />
          <Input
            aria-label="Rental remarks"
            placeholder="Remarks"
            value={form.remarks}
            onChange={(e) => setForm({ ...form, remarks: e.target.value })}
          />
          <div className="flex gap-2 sm:col-span-2">
            <Button type="button" size="sm" onClick={save}>
              {t("Save tenant")}
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={cancel}>
              Cancel
            </Button>
          </div>
        </div>
      ) : null}

      {editMode && !adding && editingIndex == null ? (
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => {
            setAdding(true)
            setForm(emptyForm())
          }}
        >
          <Plus className="size-3.5" />
          {t("Add tenant")}
        </Button>
      ) : null}
    </div>
  )
}
