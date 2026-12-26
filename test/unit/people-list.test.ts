import { describe, expect, it } from 'vitest';
import { listPeople, type Person } from 'src/ts/people-list.ts';

const people: Person[] = [
  { id: '1', name: '林一', email: 'one@example.test', roles: ['Other'] },
  { id: '2', name: '王二', email: 'two@example.test', roles: ['ExecutiveCommitteeConsultant', 'Speaker', 'Other'] },
  { id: '3', email: 'chair@example.test', roles: ['Chairman'] },
  { id: '4', name: '陳四', email: 'four@example.test' },
];
const titles = (list: ReturnType<typeof listPeople>) => list.map((person) => person.title);

describe('the list of people', () => {
  it('orders by the highest identity, with those who have none last', () => {
    expect(titles(listPeople(people))).toEqual(['chair@example.test', '王二', '林一', '陳四']);
  });

  it('names identities and puts them in the order of the organisation', () => {
    const [, two] = listPeople(people);
    expect(two!.roles.map((role) => role.label)).toEqual(['議長', '行政委員會諮詢委員', '其他']);
  });

  it('shows the address as the title where there is no name', () => {
    expect(listPeople(people)[0]).toMatchObject({ title: 'chair@example.test', subtitle: '' });
    expect(listPeople(people)[1]).toMatchObject({ title: '王二', subtitle: 'two@example.test' });
  });

  it('searches names, addresses and identities', () => {
    expect(titles(listPeople(people, '王'))).toEqual(['王二']);
    expect(titles(listPeople(people, ' FOUR@ '))).toEqual(['陳四']);
    expect(titles(listPeople(people, '議長'))).toEqual(['王二']);
    expect(listPeople(people, 'nobody')).toEqual([]);
  });

  it('keeps an identity nobody knows, by its key, and drops one that read back as nothing', () => {
    const [person] = listPeople([{ id: '5', email: 'five@example.test', roles: ['SpecialCommittee', undefined] }]);
    expect(person!.roles).toEqual([{ key: 'SpecialCommittee', label: 'SpecialCommittee' }]);
  });
});
