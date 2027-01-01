export interface DemoStudentInput {
  register_number: string;
  roll_no: string;
  name: string;
}

/**
 * Sample students for testing without uploading a file.
 * Includes a leading-zero 12-digit register number to verify text storage.
 */
export const DEMO_STUDENTS: DemoStudentInput[] = [
  { register_number: "012345678901", roll_no: "23CS001", name: "Aarav Kumar" },
  { register_number: "012345678902", roll_no: "23CS002", name: "Ananya Sharma" },
  { register_number: "012345678903", roll_no: "23CS003", name: "Bharath Raj" },
  { register_number: "012345678904", roll_no: "23CS004", name: "Deepika Nair" },
  { register_number: "012345678905", roll_no: "23CS005", name: "Harish Shankar" },
  { register_number: "012345678906", roll_no: "23CS006", name: "Keerthana Devi" },
  { register_number: "012345678907", roll_no: "23CS007", name: "Manoj Prabhu" },
  { register_number: "012345678908", roll_no: "23CS008", name: "Nandhini Vel" },
  { register_number: "012345678909", roll_no: "23CS009", name: "Praveen Mohan" },
  { register_number: "012345678910", roll_no: "23CS010", name: "Sneha Lakshmi" },
];

export const DEMO_EXAM_TEMPLATE = {
  cat_type: "CAT 1" as const,
  year: "III",
  department: "CSE",
  section: "A",
  subject_code: "CS3501",
  subject_title: "Compiler Design",
  semester: "V",
  exam_date: new Date().toISOString().slice(0, 10),
  max_marks: 50,
  pass_mark: 25,
};
