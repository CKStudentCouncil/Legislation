// The ordering and search behind the lists of accounts and of mailing-list entries. Pure, so that it can be tested.
import { DocumentSpecificIdentity } from './models.ts';

export interface Person {
  id: string;
  name?: string | undefined;
  email: string;
  // Identity keys (`DocumentSpecificIdentity.firebase`). A retired one reads back as undefined from the mailing list.
  roles?: (string | undefined)[] | undefined;
}

export interface ListedPerson {
  id: string;
  title: string;
  // The address, where the title is a name.
  subtitle: string;
  roles: { key: string; label: string }[];
}

// Where an identity stands in the enum, which is the order of the organisation (主席 first, 其他 last).
const rank = new Map(Object.keys(DocumentSpecificIdentity.VALUES).map((key, index) => [key, index]));
const rankOf = (key: string) => rank.get(key) ?? rank.size;

function listed(person: Person): ListedPerson {
  const roles = (person.roles ?? [])
    .filter((key): key is string => !!key)
    .sort((a, b) => rankOf(a) - rankOf(b))
    .map((key) => ({ key, label: DocumentSpecificIdentity.VALUES[key]?.translation ?? key }));
  const name = person.name?.trim();
  return { id: person.id, title: name || person.email, subtitle: name ? person.email : '', roles };
}

const normalize = (text: string) => text.normalize('NFKC').toLowerCase().trim();

// Everyone who matches `search` by name, address or identity, by their highest identity and then by name; those with none come last.
export function listPeople(people: Person[], search = ''): ListedPerson[] {
  const wanted = normalize(search);
  const top = (person: ListedPerson) => (person.roles[0] ? rankOf(person.roles[0].key) : rank.size + 1);
  return people
    .map(listed)
    .filter(
      (person) => !wanted || [person.title, person.subtitle, ...person.roles.map((role) => role.label)].some((t) => normalize(t).includes(wanted)),
    )
    .sort((a, b) => top(a) - top(b) || a.title.localeCompare(b.title, 'zh-Hant'));
}
