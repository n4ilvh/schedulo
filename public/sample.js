export const sample = [
  ['Monday', 'COMP 2404', '09:00', '10:20', 'Nicol 231'],
  ['Monday', 'MATH 2007', '13:00', '14:20', 'Southam 416'],
  ['Tuesday', 'PSYC 1001', '10:00', '11:20', 'Loeb C264'],
  ['Wednesday', 'COMP 2404', '09:00', '10:20', 'Nicol 231'],
  ['Wednesday', 'MATH 2007', '13:00', '14:20', 'Southam 416'],
  ['Thursday', 'PSYC 1001', '10:00', '11:20', 'Loeb C264'],
  ['Friday', 'COMP 2404 Lab', '11:30', '12:50', 'Herzberg 412'],
].map(([day, course_code, start_time, end_time, room]) => ({ day, course_code, start_time, end_time, room }));
