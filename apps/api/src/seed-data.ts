// Invented people, invented answers. Nothing here comes from a real course or a real student.

export const DEMO_PASSWORD = 'demo-password';

export const COORDINATOR = { email: 'ratna@example.com', name: 'Ratna Kusuma' };

/** These five mark the database report. Leaning is how many points out of 100 they add or take away. */
export const MARKERS = [
  { email: 'nadia@example.com', name: 'Nadia Pranoto', leaning: 3 },
  { email: 'bram@example.com', name: 'Bram Santoso', leaning: -5 },
  { email: 'citra@example.com', name: 'Citra Halim', leaning: 0 },
  { email: 'dimas@example.com', name: 'Dimas Wirawan', leaning: 1 },
  { email: 'yusuf@example.com', name: 'Yusuf Arman', leaning: -1 },
];

export const REPORT = {
  course: 'Database Systems',
  title: 'Database design report',
  tolerance: 8,
  lineTolerance: 50,
  rubric: [
    {
      title: 'Requirements and entities',
      guidance: 'Every entity comes from a stated requirement. Nothing important is missing.',
      maxPoints: 20,
    },
    {
      title: 'Keys and relationships',
      guidance: 'Primary and foreign keys are correct. Many-to-many relationships have their own table.',
      maxPoints: 20,
    },
    {
      title: 'Normalisation',
      guidance: 'Third normal form, or a stated reason for leaving it.',
      maxPoints: 25,
    },
    {
      title: 'SQL queries',
      guidance: 'The three required queries return the right rows, including the empty cases.',
      maxPoints: 20,
    },
    {
      title: 'Explanation',
      guidance: 'A reader who did not take the course can follow the choices.',
      maxPoints: 15,
    },
  ],
};

/** They join the five for the midterm. */
export const MORE_MARKERS = [
  { email: 'hana@example.com', name: 'Hana Lestari' },
  { email: 'joko@example.com', name: 'Joko Prasetya' },
  { email: 'maya@example.com', name: 'Maya Siregar' },
];

/** How everyone marks the midterm, in points out of 100. Joko is planted as strict, Maya as inconsistent. */
export const MIDTERM_HABITS: Record<string, { leaning: number; scatter: number }> = {
  'nadia@example.com': { leaning: 1, scatter: 4 },
  'bram@example.com': { leaning: -1, scatter: 4 },
  'citra@example.com': { leaning: 0, scatter: 4 },
  'dimas@example.com': { leaning: 1, scatter: 4 },
  'yusuf@example.com': { leaning: -1, scatter: 4 },
  'hana@example.com': { leaning: 0, scatter: 4 },
  'joko@example.com': { leaning: -7, scatter: 4 },
  'maya@example.com': { leaning: 0, scatter: 10 },
};

/**
 * For each rubric line, a comment for a weak, a fair and a strong answer. The four answers below are
 * used many times, so these comments stay general enough to fit any of them.
 */
export const COMMENTS: [string, string, string][] = [
  [
    'Names the entities, but not the requirement that each one serves.',
    'The main entities are right. One requirement is only mentioned in the text.',
    'The entities follow from the description.',
  ],
  [
    'The keys are named, but the choice is not defended.',
    'The keys are right. The foreign keys should be listed, not implied.',
    'Keys and links between tables are correct.',
  ],
  [
    'Does not name the normal form or show how it was reached.',
    'The tables look right, but the steps are missing.',
    'Avoids repeated values, and says where that was a choice.',
  ],
  [
    'The queries in the appendix do not handle the empty case.',
    'The query shown is right. One in the appendix returns duplicates.',
    'All three queries return the right rows.',
  ],
  [
    'Says what was done, but not often enough why.',
    'Clear in most places. The choice of keys needs a reason.',
    'Easy to follow, with a reason for most choices.',
  ],
];

export const ANSWERS = [
  `The library lends books to members, and a member can hold up to five books. A title can have several copies, so I separate Book from Copy. A loan belongs to one copy and one member.

Tables: Member(member_id, name, joined_on), Book(isbn, title, publisher), Copy(copy_id, isbn, shelf), Loan(loan_id, copy_id, member_id, due_on, returned_on).

A book can have many authors, so BookAuthor(isbn, author_id) links them. I did not store the number of free copies, because it can be counted from the loans that have no return date.

Query 2 lists members with a late loan:
SELECT DISTINCT m.name FROM Member m JOIN Loan l ON l.member_id = m.member_id WHERE l.returned_on IS NULL AND l.due_on < CURRENT_DATE;

The other two queries are in the appendix. The limit of five books is checked in the application. A constraint cannot count rows of another table.`,
  `The shop sells spare parts for motorcycles in three branches. Stock is kept for each branch, so it cannot be a column of Part.

Tables: Branch(branch_id, city, postal_code), Part(part_id, name, price), Stock(branch_id, part_id, quantity), Sale(sale_id, branch_id, sold_at), SaleLine(sale_id, part_id, quantity, unit_price).

The key of Stock is the pair of branch and part, so the same part cannot appear twice in one branch. SaleLine keeps the price at the time of the sale.

Query 3 shows the stock value for each branch:
SELECT b.city, SUM(s.quantity * p.price) FROM Branch b JOIN Stock s ON s.branch_id = b.branch_id JOIN Part p ON p.part_id = s.part_id GROUP BY b.city;

Queries 1 and 2 are in the appendix. I kept city and postal code together in Branch because there are only three branches.`,
  `A football league has teams, players and matches. A player can move to another team during the season, so the team is not a column of Player.

Tables: Team(team_id, name), Player(player_id, name, born_on), Contract(player_id, team_id, from_date, to_date), Match(match_id, home_id, away_id, played_on), Goal(match_id, minute, player_id).

Match points to Team twice. A check makes sure that home and away are different. The score is not stored, because it can be counted from Goal.

Query 1 is the list of players without a goal:
SELECT p.name FROM Player p LEFT JOIN Goal g ON g.player_id = p.player_id WHERE g.player_id IS NULL;

Queries 2 and 3 are in the appendix. Own goals are not modelled. They would need the team that receives the goal.`,
  `The campus rents rooms to student clubs. A booking is for one room and one time slot, and a club pays a deposit once for each semester.

Tables: Club(club_id, name, contact), Room(room_id, building, capacity), Booking(booking_id, room_id, club_id, starts_at, ends_at), Deposit(club_id, semester, paid_on).

Two bookings must not overlap in the same room. I first wrote a trigger, then found that PostgreSQL can do this with an exclusion constraint, so I used that.

Query 2 finds the rooms that are free tomorrow between 10:00 and 12:00 with NOT EXISTS on Booking.

The other two queries are in the appendix. The contact of a club is one phone number. If a club has two contacts, the table must be split.`,
];

/** The answer and the two marks behind the demo's main review. */
export const FEATURED = {
  reference: 'S-014',
  work: `The clinic has three doctors and takes appointments by phone. The report must show who came, what they paid, and which appointments were missed.

Entities. Patient, Doctor and Appointment come from the first requirement. Payment comes from the second, because one appointment can be paid in two parts. A missed appointment is a status, not an entity.

Tables: Patient(patient_id, name, phone), Doctor(doctor_id, name, fee), Appointment(appointment_id, patient_id, doctor_id, starts_at, status, fee_charged), Payment(payment_id, appointment_id, amount, paid_at).

Normalisation. All tables are in third normal form. Appointment has fee_charged although Doctor already has a fee. I did this on purpose: when a doctor changes the fee, old invoices must keep the old amount.

Query 1, appointments of today:
SELECT p.name, a.starts_at FROM Appointment a JOIN Patient p ON p.patient_id = a.patient_id WHERE a.starts_at::date = CURRENT_DATE;

Query 2, unpaid appointments:
SELECT a.appointment_id FROM Appointment a JOIN Payment y ON y.appointment_id = a.appointment_id GROUP BY a.appointment_id, a.fee_charged HAVING SUM(y.amount) < a.fee_charged;

Query 3, missed appointments for each patient:
SELECT p.name, COUNT(*) FROM Patient p JOIN Appointment a ON a.patient_id = p.patient_id WHERE a.status = 'missed' GROUP BY p.patient_id, p.name;

I chose appointment_id as the key instead of patient and time, because the reception sometimes moves an appointment.`,
  marks: [
    {
      points: [18, 18, 22.5, 15, 13],
      comments: [
        'Payment as its own entity is justified by the part payments.',
        'The reason for a separate appointment key is good.',
        'fee_charged is a different fact from the current fee, and the report says why. This is not a repeated value.',
        'Query 2 misses appointments with no payment at all, because of the inner join.',
        'Short and clear. Each choice has a reason.',
      ],
    },
    {
      points: [17, 17, 11, 13, 11.5],
      comments: [
        'Complete. The three doctors could have specialities.',
        'Correct keys.',
        'fee_charged repeats Doctor.fee, so Appointment is not in third normal form as claimed.',
        'Query 2 is wrong for appointments without a payment.',
        'Clear, but the claim about normal forms is not proved.',
      ],
    },
  ],
};

export const REASONS = [
  'I read it again. Both comments name the same fault, and one mark takes points for it on two lines.',
  'I ran the queries on the sample data and stay closer to the mark that did the same.',
  'Both marks are defensible. The explanation is thin, so I stay between them.',
];

export const EXERCISE = {
  course: 'Web Programming',
  title: 'REST API exercise',
  tolerance: 3,
  lineTolerance: 50,
  rubric: [
    { title: 'Routes and status codes', guidance: 'Each route answers with the right code.', maxPoints: 15 },
    { title: 'Validation', guidance: 'Bad input is refused with a useful message.', maxPoints: 15 },
    { title: 'Tests', guidance: 'At least one test for each route.', maxPoints: 10 },
  ],
};

export const EXERCISE_ANSWER = `The API keeps a list of books. GET /books returns 200 with a list, POST /books returns 201 with the new book, and GET /books/:id returns 404 when the book does not exist.

The title must have 1 to 200 characters. A request with a wrong title gets 400 and the name of the field.

There are six tests. The test for DELETE is missing.`;

export const MIDTERM = {
  course: 'Algorithms',
  title: 'Midterm: sorting and graphs',
  tolerance: 10,
  lineTolerance: null,
  rubric: [
    { title: 'Correct algorithm', guidance: 'It gives the right result for every valid input.', maxPoints: 40 },
    { title: 'Running time', guidance: 'The bound is right and its reason is stated.', maxPoints: 25 },
    { title: 'Argument', guidance: 'Says why the algorithm stops and why the result is right.', maxPoints: 20 },
    { title: 'Edge cases', guidance: 'Empty input, equal values, and a graph in several parts.', maxPoints: 15 },
  ],
};

export const MIDTERM_ANSWERS = [
  `1a. I use merge sort. Split the list in two, sort each half, and merge them. Merging compares the first elements and takes the smaller one, so the result is sorted when both halves are sorted. A list with zero or one element is sorted already.

1b. There are log n levels and each level moves n elements, so O(n log n) in every case. The extra memory is O(n).

2. Breadth-first search from the start node gives the smallest number of edges. I mark a node when it goes into the queue, not when it comes out, so no node goes in twice. For a graph in several parts I start again from every unmarked node.`,
  `1a. Quicksort with the last element as pivot. Smaller elements go left, the others go right, and both sides are sorted the same way.

1b. O(n log n) on average. If the list is already sorted, the pivot is always the largest, so it becomes O(n squared). A random pivot makes this unlikely.

2. I use depth-first search with a list of visited nodes. It visits every node that can be reached. The time is O(V + E), because each edge is looked at once from each side.`,
  `1a. Insertion sort. Take each element and move it left until the element before it is not larger. Equal elements keep their order.

1b. Two loops, so O(n squared). When the list is almost sorted the inner loop stops early, and it is close to O(n).

2. Dijkstra with a priority queue. All weights must be zero or more. With a negative edge, a node that is finished could still get a shorter path, and the algorithm does not look at it again.`,
];
