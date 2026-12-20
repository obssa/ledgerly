<?php

declare(strict_types=1);

namespace App\Domain\Sales;

use App\Domain\Documents\DocumentPdf;
use App\Domain\Sales\Models\Document;
use App\Domain\Tenancy\Models\Company;

/**
 * Module 2: an invoice or credit note as a PDF file, to download, print or attach to its email. The page is the one
 * layout every sales document prints in (App\Domain\Documents\DocumentPdf): letterhead, Bill to and Ship to, the lines,
 * tax for each rate, the total in words, terms, page numbers, and DRAFT or VOID across a page that is not live.
 */
final class InvoicePdf
{
    public function __construct(private readonly DocumentPdf $layout) {}

    public function render(Company $company, Document $invoice): string
    {
        return $this->layout->render($company, $invoice);
    }

    public function html(Company $company, Document $invoice): string
    {
        return $this->layout->html($company, $invoice);
    }

    /**
     * What the document is called on paper: a credit note, or (120) a tax invoice when the company is registered for
     * VAT on its date, else an invoice. The PDF and the printed page (the invoice's "title") say the same.
     */
    public static function title(Company $company, Document $invoice): string
    {
        return DocumentPdf::title($company, $invoice);
    }
}
