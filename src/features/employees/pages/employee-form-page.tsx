import { zodResolver } from '@hookform/resolvers/zod';
import { ArrowLeft } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm, useWatch } from 'react-hook-form';
import { Link, useNavigate, useParams } from 'react-router';
import { z } from 'zod';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  DatePicker,
  Input,
  Select,
  Textarea,
  useToast,
} from '@/components/ui';
import type { EmployeeDetailResponse } from '@/features/employees/types';
import { callApiRpc } from '@/lib/api-rpc';
import { todayInBusinessTZ } from '@/lib/dates';
import { getSupabaseClient } from '@/lib/supabase';

const employeeFormSchema = z.object({
  full_name: z.string().trim().min(2, 'Full name is required.'),
  phone: z.string().trim().optional(),
  email: z.string().trim().email('Invalid email.').or(z.literal('')).optional(),
  village: z.string().trim().optional(),
  address: z.string().trim().optional(),
  joining_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD date format.'),
  category: z.enum(['monthly', 'daily']),
  rate: z
    .string()
    .trim()
    .refine((v) => !Number.isNaN(Number(v)) && Number(v) > 0, 'Rate must be greater than 0.'),
});

type EmployeeFormValues = z.infer<typeof employeeFormSchema>;

export function EmployeeFormPage() {
  const { id } = useParams<{ id: string }>();
  const isEdit = Boolean(id);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [photoName, setPhotoName] = useState<string | null>(null);
  const [photoFile, setPhotoFile] = useState<File | null>(null);

  const detailQuery = useQuery({
    queryKey: ['employee-detail', id],
    enabled: isEdit,
    queryFn: () => callApiRpc<EmployeeDetailResponse>('employee_detail', { p_id: id }),
  });

  const {
    register,
    handleSubmit,
    setValue,
    control,
    reset,
    formState: { errors },
  } = useForm<EmployeeFormValues>({
    resolver: zodResolver(employeeFormSchema),
    defaultValues: {
      full_name: '',
      phone: '',
      email: '',
      village: '',
      address: '',
      joining_date: todayInBusinessTZ(),
      category: 'monthly',
      rate: '',
    },
  });

  const joiningDateValue = useWatch({ control, name: 'joining_date' });
  const categoryValue = useWatch({ control, name: 'category' });

  useEffect(() => {
    if (isEdit && detailQuery.data) {
      const emp = detailQuery.data.employee;
      const latest = detailQuery.data.compensation[0];
      reset({
        full_name: emp.full_name,
        phone: emp.phone,
        email: emp.email,
        village: emp.village,
        address: emp.address,
        joining_date: emp.joining_date,
        category: latest?.category ?? 'monthly',
        rate: latest?.monthly_salary ?? latest?.daily_rate ?? '1',
      });
    }
  }, [detailQuery.data, isEdit, reset]);

  const saveMutation = useMutation({
    mutationFn: async (values: EmployeeFormValues) => {
      const uploadPhoto = async (employeeId: string): Promise<string | undefined> => {
        if (!photoFile) return undefined;
        const client = getSupabaseClient();
        if (!client) throw new Error('Storage client unavailable for photo upload.');
        const ext = photoFile.name.split('.').pop()?.toLowerCase() || 'jpg';
        const objectPath = `${employeeId}/avatar-${Date.now()}.${ext}`;
        const { error: uploadErr } = await client.storage
          .from('employee-photos')
          .upload(objectPath, photoFile, { upsert: true, contentType: photoFile.type });
        if (uploadErr) {
          throw new Error(`Photo upload failed: ${uploadErr.message}`);
        }
        return objectPath;
      };

      if (isEdit && id && detailQuery.data) {
        const uploadedPath = await uploadPhoto(id);
        return callApiRpc<{ id: string }>('update_employee', {
          p_id: id,
          p_payload: {
            full_name: values.full_name,
            phone: values.phone ?? '',
            email: values.email ?? '',
            village: values.village ?? '',
            address: values.address ?? '',
            joining_date: values.joining_date,
            ...(uploadedPath ? { photo_path: uploadedPath } : {}),
          },
          p_expected_version: detailQuery.data.employee.row_version,
        });
      }

      const created = await callApiRpc<{ id: string; employee_code: string; row_version: number }>(
        'create_employee',
        { p_payload: values },
      );

      if (photoFile) {
        const uploadedPath = await uploadPhoto(created.id);
        if (uploadedPath) {
          await callApiRpc('update_employee', {
            p_id: created.id,
            p_payload: { photo_path: uploadedPath },
            p_expected_version: created.row_version,
          });
        }
      }
      return created;
    },
    onSuccess: (res) => {
      notify({
        title: isEdit ? 'Employee updated' : 'Employee created',
        tone: 'success',
      });
      void queryClient.invalidateQueries({ queryKey: ['employees'] });
      void queryClient.invalidateQueries({ queryKey: ['employee-detail', res.id] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard-summary'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard-attendance-analytics'] });
      void navigate(`/employees/${res.id}`);
    },
    onError: (err) => {
      notify({
        title: 'Save failed',
        description: err instanceof Error ? err.message : 'Unable to save employee.',
        tone: 'danger',
      });
    },
  });

  const handlePhotoSelect = (file: File | undefined) => {
    setPhotoError(null);
    if (!file) {
      setPhotoName(null);
      setPhotoFile(null);
      return;
    }
    const allowed = ['image/jpeg', 'image/png', 'image/webp'];
    if (!allowed.includes(file.type)) {
      setPhotoError('Only JPG, PNG, or WebP images are allowed.');
      setPhotoFile(null);
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setPhotoError('Photo must be 2 MB or smaller.');
      setPhotoFile(null);
      return;
    }
    setPhotoName(file.name);
    setPhotoFile(file);
  };

  return (
    <div className="flex flex-col gap-5">
      <div>
        <Link
          to={isEdit && id ? `/employees/${id}` : '/employees'}
          className="inline-flex items-center gap-1.5 text-[13px] text-accent"
        >
          <ArrowLeft className="h-4 w-4" /> Back
        </Link>
        <h1 className="mt-1 text-[24px] font-semibold tracking-tight text-text">
          {isEdit ? 'Edit Employee' : 'New Employee'}
        </h1>
      </div>

      <Card className="max-w-2xl">
        <CardHeader>
          <CardTitle>Employee Profile</CardTitle>
          <CardDescription>
            Permanent employee ID (EMP-####) is assigned automatically by Postgres.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form
            onSubmit={(e) => void handleSubmit((vals) => saveMutation.mutate(vals))(e)}
            className="grid grid-cols-1 gap-4 sm:grid-cols-2"
          >
            <div className="sm:col-span-2">
              <Input
                label="Full name"
                error={errors.full_name?.message}
                {...register('full_name')}
              />
            </div>

            <Input label="Phone" error={errors.phone?.message} {...register('phone')} />
            <Input
              label="Email"
              type="email"
              error={errors.email?.message}
              {...register('email')}
            />

            <DatePicker
              label="Joining date (IST)"
              value={joiningDateValue}
              onChange={(d) => setValue('joining_date', d, { shouldValidate: true })}
              error={errors.joining_date?.message}
            />

            <Input label="Village" error={errors.village?.message} {...register('village')} />

            {!isEdit ? (
              <>
                <Select
                  label="Pay category"
                  error={errors.category?.message}
                  options={[
                    { value: 'monthly', label: 'Monthly Salary' },
                    { value: 'daily', label: 'Daily Wage' },
                  ]}
                  {...register('category')}
                />
                <Input
                  label={
                    categoryValue === 'monthly' ? 'Monthly Salary (INR)' : 'Daily Wage Rate (INR)'
                  }
                  prefixNode={<span className="font-mono text-[13px]">₹</span>}
                  error={errors.rate?.message}
                  {...register('rate')}
                />
              </>
            ) : null}

            <div className="sm:col-span-2">
              <Textarea label="Address" error={errors.address?.message} {...register('address')} />
            </div>

            <div className="sm:col-span-2 flex flex-col gap-1.5">
              <label htmlFor="emp-photo" className="text-[13px] font-medium text-text">
                Photo (JPG/PNG/WebP, max 2 MB)
              </label>
              <input
                id="emp-photo"
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={(e) => handlePhotoSelect(e.target.files?.[0])}
                className="text-[13px] text-text-muted"
              />
              {photoName ? (
                <p className="text-[12px] text-text-muted">Selected: {photoName}</p>
              ) : null}
              {photoError ? (
                <p className="text-[12px] text-danger" role="alert">
                  {photoError}
                </p>
              ) : null}
            </div>

            <div className="sm:col-span-2 flex justify-end gap-2 pt-2">
              <Button
                variant="secondary"
                onClick={() => void navigate(isEdit && id ? `/employees/${id}` : '/employees')}
              >
                Cancel
              </Button>
              <Button type="submit" isLoading={saveMutation.isPending}>
                {isEdit ? 'Save Changes' : 'Create Employee'}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
