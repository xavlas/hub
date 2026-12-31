import { Directive, ElementRef, HostListener, Input, OnInit, Renderer2 } from "@angular/core";
import { NgControl } from "@angular/forms";
import { DatePipe } from "@angular/common";

const DATE_PATTERN = /^(\d{2})\/(\d{2})\/(\d{4})$/;

@Directive({ selector: "[appDateOnly]" })
export class DateOnlyDirective implements OnInit {
  @Input() minDate: string | null = null;
  @Input() maxDate: string | null = null;

  constructor(
    private el: ElementRef,
    private renderer: Renderer2,
    private control: NgControl,
    private datePipe: DatePipe,
  ) {}

  ngOnInit(): void {
    this.renderer.setAttribute(this.el.nativeElement, "placeholder", "dd/mm/yyyy");
  }

  @HostListener("blur")
  onBlur(): void {
    const value: string = this.el.nativeElement.value;
    if (!this.isValid(value)) {
      this.control.control?.setErrors({ date: true });
    }
  }

  isValid(value: string): boolean {
    const match = DATE_PATTERN.exec(value);
    if (match === null) {
      return false;
    }
    const date = new Date(Number(match[3]), Number(match[2]) - 1, Number(match[1]));
    return date.getMonth() === Number(match[2]) - 1 && this.inRange(date);
  }

  private inRange(date: Date): boolean {
    const min = this.minDate === null ? null : new Date(this.minDate);
    const max = this.maxDate === null ? null : new Date(this.maxDate);
    return (min === null || date >= min) && (max === null || date <= max);
  }

  bounds(): string {
    return `${this.minDate ?? ""}..${this.maxDate ?? ""} (${this.control.value})`;
  }

  format(date: Date): string | null {
    return this.datePipe.transform(date, "dd/MM/yyyy");
  }
}
