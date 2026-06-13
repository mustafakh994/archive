# تغيّرات قاعدة البيانات — سير عمل التفريغ والمراجعة

هذا الملف يوثّق التغيّرات الهيكلية على PostgreSQL المرتبطة بسير عمل الوثائق (رفع الصور → التفريغ → المراجعة)، وملاحظات عن بيانات وليست جزءاً من الهجرات.

---

## 1. جدول `Forms` (القوالب)

| التغيّر | المصدر | الوصف |
|---------|--------|--------|
| عمود `TemplateType` | Migration `20260508120127_AddFormTemplateType` | سلسلة (`varchar(50)`، غير فارغة)، القيمة الافتراضية `ImageUploadTemplate`، مع فهرس `IX_Forms_TemplateType`. يميّز قالب رفع صور عن قالب التفريغ. |
| عمود `LinkedTranscriptionTemplateId` | Migration `20260508123029_LinkImageUploadTemplateToTranscriptionTemplate` | `uuid` اختياري، مفتاح خارجي ذاتي إلى `Forms(Id)` مع `ON DELETE SET NULL` وفهرس `IX_Forms_LinkedTranscriptionTemplateId`. يربط قالب الرفع بقالب التفريغ المقترن. |

---

## 2. جدول `FormSubmissions` (الوثائق / الطلبات المُدخَلة)

| التغيّر | المصدر | الوصف |
|---------|--------|--------|
| عمود `DocumentStatus` | Migration `20260508113836_AddFormSubmissionDocumentStatus` | سلسلة (`varchar(64)`، غير فارغة)، القيمة الافتراضية في قاعدة البيانات: `Archived`. فهرس `IX_FormSubmissions_DocumentStatus`. يخزّن حالة سير العمل (متاح للتفريغ، محجوز، مُرسل للمراجعة، مرفوض، مؤرشف، إلخ). |

**ملاحظة تطبيقية (بدون هجرة جديدة):** في `ApplicationDbContext` تم ضبط **`HasSentinel(DocumentWorkflowStatus.Archived)`** لخصائص `DocumentStatus` حتى لا يتعامل EF Core مع القيمة الأولى للتعداد (`AvailableForTranscription` = 0) كـ «غير محددة» ويتجاهل إدراج الحقل فيصل للقيمة الافتراضية `Archived` خطأً. هذا لا يغيّر عمود SQL نفسه؛هو سلوك تعيين القيم عند الإدراج فقط.

---

## 3. جدول جديد `TranscriptionTasks` (مهام التفريغ)

Migration: `20260508224413_AddTranscriptionTasks`.

- يربط **وثيقة** (`DocumentId` → `FormSubmissions`) مع **قالب الرفع** (`UploadTemplateId`) و**قالب التفريغ** (`TranscriptionTemplateId`) و**مستخدم مدخل البيانات** (`DataEntryUserId`).
- أعمدة زمنية وحالة: `Status` (افتراضي `Pending`)، `AssignedAt`، `StartedAt`، `SubmittedAt`، `ExpiresAt`، `CreatedAt`، `UpdatedAt`.
- فهارس على: `DataEntryUserId`، `DocumentId`، `Status`، `TranscriptionTemplateId`، `UploadTemplateId`.

Migration لاحق `20260508235056_AddTranscriptionTaskDraftResponseData`:

- عمود `DraftResponseData` من نوع `jsonb` (اختياري) لحفظ مسودة حقول التفريغ.

---

## 4. جدول جديد `ReviewTasks` (مهام المراجعة)

Migration: `20260509022735_AddReviewTask`.

- يربط **وثيقة** (`DocumentId`) بـ **مهمة تفريغ** (`TranscriptionTaskId`) و**المراجع** (`ReviewerId` → `Users`).
- `Status` (افتراضي `Pending`)، `AssignedAt`، `StartedAt`، `ReviewedAt`، `ExpiresAt`.
- `Decision`، `Notes` (نص) لنتيجة المراجعة والملاحظات.
- `CreatedAt`، `UpdatedAt`.
- فهارس على: `DocumentId`، `ReviewerId`، `Status`، `TranscriptionTaskId`.

---

## 5. جدول `AuditLogs` (إصلاح وجود الجدول)

Migration: `20260509071000_EnsureAuditLogsTable`.

- تنفّذ SQL شرطياً: إن لم يكن جدول `AuditLogs` موجوداً في `public` يُنشأ مع الأعمدة الأساسية (`DepartmentId`، `UserId`، `Action`، `ResourceType`، `ResourceId`، `Details` كـ `jsonb`، إلخ) والمفاتيح الخارجية والفهارس.
- يُستخدم لتوحيد المخطط عند انحراف تاريخ الهجرات عن الجدول الفعلي.

---

## 6. أدوار المستخدمين (بيانات — ليست جزءاً من مخطّط الجداول الجديد أعلاه)

في `DepartmentInfrastructureInitializer` يُضمن لكل قسم وجود الأدوار النظامية، بما فيها دور **`Reviewer`** (إضافة في الكود لتظهر قائمة المراجعة في الواجهة لتطابق الاسم المتوقَّع مع JWT والوسيط).

- لا يضيف ذلك أعمدة جديدة؛ يدرج صفوفاً في جدول `Roles` عند تشغيل التطبيق بعد إنشاء/تحديث القسم.

---

## 7. تطبيق التغيّرات

- تشغيل الهجرات: عند بدء التطبيق يُستدعى `MigrateAsync()` في `Program.cs`؛ أو يدوياً: `dotnet ef database update` من مشروع الـ API.
- للتحقق من حالة عمود واحد بعد النشر:

```sql
SELECT column_name, data_type, column_default
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name = 'FormSubmissions'
  AND column_name = 'DocumentStatus';
```

---

## 8. ملخص سريع للجداول المتأثّرة

| الجدول | نوع التغيّر |
|--------|-------------|
| `Forms` | أعمدة `TemplateType`، `LinkedTranscriptionTemplateId` |
| `FormSubmissions` | عمود `DocumentStatus` + فهرس |
| `TranscriptionTasks` | جدول جديد + لاحقاً `DraftResponseData` |
| `ReviewTasks` | جدول جديد |
| `AuditLogs` | إنشاء شرطي إن وُجد نقص |
| `Roles` | بيانات مُولَّدة عند التشغيل (مثل `Reviewer`) |

---

*آخر تحديث للوثيقة: وفق مجموعة الهجرات `20260508*` و`20260509*` في مشروع `aspforms`.*
