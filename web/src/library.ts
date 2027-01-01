/**
 * The program library (SPEC 4.5): the bundled preset
 * programs, presented as magazine listings - a title, a line
 * about what the program computes, the listing itself, and
 * an expression to try once it is loaded.
 *
 * The listings are the core's sample programs, imported as
 * text from core/samples at build time, so the text the
 * library offers is the very text the core's sample suite
 * runs: held once, never copied. Loading an entry is the
 * program file load of SPEC 4.3, through programfile.ts.
 */

import averageSource from '../../core/samples/average.fundamental?raw';
import factorialSource from '../../core/samples/factorial.fundamental?raw';
import fibonacciSource from '../../core/samples/fibonacci.fundamental?raw';
import gcdSource from '../../core/samples/gcd.fundamental?raw';
import loanSource from '../../core/samples/loan.fundamental?raw';

/** One listing in the library. */
export type LibraryEntry = {
  readonly id: string;
  readonly title: string;
  readonly about: string;
  readonly example: string;
  readonly result: string;
  readonly source: string;
};

/** The library, the worked examples of SPEC 3.9 first and the prelude program last. */
export const LIBRARY: readonly LibraryEntry[] = [
  {
    id: 'factorial',
    title: 'Factorial',
    about: 'FACT(N) is the product 1 x 2 x ... x N, by recursion on N.',
    example: 'FACT(5)',
    result: '120',
    source: factorialSource,
  },
  {
    id: 'gcd',
    title: 'Greatest common divisor',
    about: 'GCD(A, B) is the largest integer that divides both A and B.',
    example: 'GCD(48, 36)',
    result: '12',
    source: gcdSource,
  },
  {
    id: 'fibonacci',
    title: 'Fibonacci numbers',
    about: 'FIB(N) is the Nth Fibonacci number, each the sum of the two before it.',
    example: 'FIB(10)',
    result: '55',
    source: fibonacciSource,
  },
  {
    id: 'loan',
    title: 'Loan balance',
    about: 'BALANCE(B, R, P, M) is what remains of a loan of B after M monthly payments of P, at R percent interest a month.',
    example: 'BALANCE(10000, 1, 1000, 3)',
    result: '7272',
    source: loanSource,
  },
  {
    id: 'average',
    title: 'Average of a list',
    about: 'AVERAGE(XS) is the mean of a list of integers, over the prelude (SPEC 3.8).',
    example: 'AVERAGE(CONS(10, CONS(20, CONS(30, NIL))))',
    result: '20',
    source: averageSource,
  },
];
