# C++ inheritance and calls to inherited methods, brief

Branch `fix/cpp-inherited-calls`, from `main`. Producer `producers/codegraph` only. No change to the kernel, to an
ontology or to the index CodeGraph builds.

## 1. What is wrong today

- **Inheritance.** Many C++ `extends` links are not inheritance: CodeGraph 1.6.2 also records the type
  of every data member of a class as `extends` (a class "inherits" from the enum, the typedef or the class of a member).
  The targets include type aliases and enums, which nothing can inherit from. The references it could not resolve have
  the same defect (`unresolved_extends`).
- **Calls on an object.** For `object.Method()` or `object->Method()`, CodeGraph guesses
  the class of the object; decision 32.33 only checks that the class it chose is not in another executable. When the
  guess is a class of the same program or of a library, a wrong one is asserted.
- **Inherited methods.** When the class of the object does not define the method, CodeGraph takes a namesake anywhere,
  or leaves the call unresolved, although the parent that defines it is in the repository.

- **A lost base class.** CodeGraph drops a class whose head holds a preprocessor condition between its name and its
  `{`. When a common base is written so, all the classes that inherit from it lose their parent. The `index` command
  already blanks the export macros of a class head in the work copy; it blanks such a condition the same way.

## 2. The rule

**Inheritance, first, since the calls depend on it.** The parents are read in the declaration of the class. Each name is
resolved by the project rule of 32.33: the same file, then the programs of the file, then the libraries, then the files
no project covers; among several, the one the file includes. One class: an asserted `extends`. None, or several: an
`unresolved_extends`, which is a gap. What CodeGraph recorded as `extends` and is not in the declaration becomes a
`references` link: the class does use that type, so the dependency stays, under its true name.

**Calls.** The class of the object is read in the code: the declaration of the variable in the function, a parameter, a
member of the class or of its parents, a global of the file or of a header it includes. For an `auto`, a cast, a loop or
a lambda, it is read in the value: what the method returns, the type of the cast, the elements of the container. The
method is then looked for in that class, then in its parents, nearest first.

| Case | Result |
| --- | --- |
| Found, one definition | asserted, on that method |
| The class or a parent declares it, but its body is not in the sources | never replaced by a farther parent's |
| Not found, class of the object unknown, or several candidates | what CodeGraph chose stays, as a hypothesis |
| What CodeGraph chose is in another executable (32.33) | unresolved, as today |
| CodeGraph found nothing, and the rule finds one definition | asserted, new |

A call without a receiver uses the class of the caller in the same way; `Name::Method()` uses the class `Name`. A
constructor and a free function are not concerned. A hypothesis is a link whose evidence is an inference (`run_weak`),
as for the references CodeGraph resolves without certainty: nothing new in the ontology.

## 3. Done means

- Invented examples in tests for every row above, and for the project rule.
- A random sample checked in the source, before and after: at least 50 inheritance links and 50 calls to inherited
  methods, with the number of wrong ones.
- A dry run against what the hub holds, with time and memory.
- An index without C or C++ gives the items it gave.

## 4. State, 2026-12-23

Built, and replayed without writing on a large C++ repository: no wrong link left in the samples checked in the source.
Two lessons:

- **A right call turned into a hypothesis is a loss too.** The chain from a screen to its tables follows the asserted
  calls only. The first version doubted every object declared `auto`, and cut chains that were right: the type of an
  `auto`, of a cast and of a loop's elements is therefore read.
- **Replay the readers that follow.** The defect showed only when the chain was computed again, not on the calls alone.
