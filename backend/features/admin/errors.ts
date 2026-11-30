import { createError } from "../../common/results.ts";

export const AdminErrors = {
  InvalidCredentials: createError(
    "AUTH_INVALID_CREDENTIALS",
    "Invalid username or password.",
    "اسم المستخدم أو كلمة المرور غير صحيحة."
  ),
  Unauthorized: createError(
    "AUTH_UNAUTHORIZED",
    "Please sign in to continue.",
    "يرجى تسجيل الدخول للمتابعة."
  ),
  NotFound: createError(
    "ADMIN_NOT_FOUND",
    "The admin account was not found.",
    "لم يتم العثور على حساب المشرف."
  ),
  CurrentPasswordRequired: createError(
    "ADMIN_CURRENT_PASSWORD_REQUIRED",
    "Enter your current password to save these changes.",
    "أدخل كلمة المرور الحالية لحفظ هذه التغييرات."
  ),
  WrongCurrentPassword: createError(
    "ADMIN_WRONG_CURRENT_PASSWORD",
    "The current password you entered is incorrect.",
    "كلمة المرور الحالية غير صحيحة."
  ),
  UsernameInvalid: createError(
    "ADMIN_USERNAME_INVALID",
    "Username must be 3 to 50 letters, numbers, dots, underscores, or dashes.",
    "يجب أن يتكون اسم المستخدم من 3 إلى 50 حرفاً إنجليزياً أو رقماً أو نقطة أو شرطة."
  ),
  UsernameTaken: createError(
    "ADMIN_USERNAME_TAKEN",
    "An active admin with this username already exists.",
    "يوجد مشرف نشط بهذا الاسم بالفعل."
  ),
  PasswordTooShort: createError(
    "ADMIN_PASSWORD_TOO_SHORT",
    "Password must be at least 10 characters.",
    "يجب ألا تقل كلمة المرور عن 10 أحرف."
  ),
  PasswordTooLong: createError(
    "ADMIN_PASSWORD_TOO_LONG",
    "Password cannot exceed 72 bytes.",
    "لا يمكن أن تتجاوز كلمة المرور 72 بايت."
  ),
  PasswordSameAsUsername: createError(
    "ADMIN_PASSWORD_SAME_AS_USERNAME",
    "Password must not match the username.",
    "يجب ألا تطابق كلمة المرور اسم المستخدم."
  ),
  LanguageInvalid: createError(
    "ADMIN_LANGUAGE_INVALID",
    "Language must be 'en' or 'ar'.",
    "يجب أن تكون اللغة 'en' أو 'ar'."
  ),
  NothingToUpdate: createError(
    "ADMIN_NOTHING_TO_UPDATE",
    "Provide at least one field to update.",
    "يرجى تعديل حقل واحد على الأقل للحفظ."
  ),
} as const;
