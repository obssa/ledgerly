<?php

declare(strict_types=1);

namespace App\Support;

/**
 * Countries a person can pick: the ISO 3166-1 list (and Kosovo, XK), each with its international calling code, its
 * usual currency and its English name. The web app keeps the same list in apps/web/src/lib/countries.ts
 * (countries.test.ts keeps them equal). Customers' and suppliers' addresses name one of these (ContactRules).
 */
final class Countries
{
    /** @var array<string, array{0: string, 1: ?string, 2: string}> code => [calling code, currency, English name] */
    public const DATA = [
        'AD' => ['376', 'EUR', 'Andorra'],
        'AE' => ['971', 'AED', 'United Arab Emirates'],
        'AF' => ['93', 'AFN', 'Afghanistan'],
        'AG' => ['1 268', 'XCD', 'Antigua and Barbuda'],
        'AI' => ['1 264', 'XCD', 'Anguilla'],
        'AL' => ['355', 'ALL', 'Albania'],
        'AM' => ['374', 'AMD', 'Armenia'],
        'AO' => ['244', 'AOA', 'Angola'],
        'AQ' => ['672', null, 'Antarctica'],
        'AR' => ['54', 'ARS', 'Argentina'],
        'AS' => ['1 684', 'USD', 'American Samoa'],
        'AT' => ['43', 'EUR', 'Austria'],
        'AU' => ['61', 'AUD', 'Australia'],
        'AW' => ['297', 'AWG', 'Aruba'],
        'AX' => ['358', 'EUR', 'Åland Islands'],
        'AZ' => ['994', 'AZN', 'Azerbaijan'],
        'BA' => ['387', 'BAM', 'Bosnia and Herzegovina'],
        'BB' => ['1 246', 'BBD', 'Barbados'],
        'BD' => ['880', 'BDT', 'Bangladesh'],
        'BE' => ['32', 'EUR', 'Belgium'],
        'BF' => ['226', 'XOF', 'Burkina Faso'],
        'BG' => ['359', 'EUR', 'Bulgaria'],
        'BH' => ['973', 'BHD', 'Bahrain'],
        'BI' => ['257', 'BIF', 'Burundi'],
        'BJ' => ['229', 'XOF', 'Benin'],
        'BL' => ['590', 'EUR', 'Saint Barthélemy'],
        'BM' => ['1 441', 'BMD', 'Bermuda'],
        'BN' => ['673', 'BND', 'Brunei'],
        'BO' => ['591', 'BOB', 'Bolivia'],
        'BQ' => ['599', 'USD', 'Caribbean Netherlands'],
        'BR' => ['55', 'BRL', 'Brazil'],
        'BS' => ['1 242', 'BSD', 'Bahamas'],
        'BT' => ['975', 'BTN', 'Bhutan'],
        'BV' => ['47', 'NOK', 'Bouvet Island'],
        'BW' => ['267', 'BWP', 'Botswana'],
        'BY' => ['375', 'BYN', 'Belarus'],
        'BZ' => ['501', 'BZD', 'Belize'],
        'CA' => ['1', 'CAD', 'Canada'],
        'CC' => ['61', 'AUD', 'Cocos (Keeling) Islands'],
        'CD' => ['243', 'CDF', 'Congo (DRC)'],
        'CF' => ['236', 'XAF', 'Central African Republic'],
        'CG' => ['242', 'XAF', 'Congo (Republic)'],
        'CH' => ['41', 'CHF', 'Switzerland'],
        'CI' => ['225', 'XOF', 'Côte d\'Ivoire'],
        'CK' => ['682', 'NZD', 'Cook Islands'],
        'CL' => ['56', 'CLP', 'Chile'],
        'CM' => ['237', 'XAF', 'Cameroon'],
        'CN' => ['86', 'CNY', 'China'],
        'CO' => ['57', 'COP', 'Colombia'],
        'CR' => ['506', 'CRC', 'Costa Rica'],
        'CU' => ['53', 'CUP', 'Cuba'],
        'CV' => ['238', 'CVE', 'Cape Verde'],
        'CW' => ['599', 'XCG', 'Curaçao'],
        'CX' => ['61', 'AUD', 'Christmas Island'],
        'CY' => ['357', 'EUR', 'Cyprus'],
        'CZ' => ['420', 'CZK', 'Czechia'],
        'DE' => ['49', 'EUR', 'Germany'],
        'DJ' => ['253', 'DJF', 'Djibouti'],
        'DK' => ['45', 'DKK', 'Denmark'],
        'DM' => ['1 767', 'XCD', 'Dominica'],
        'DO' => ['1 809', 'DOP', 'Dominican Republic'],
        'DZ' => ['213', 'DZD', 'Algeria'],
        'EC' => ['593', 'USD', 'Ecuador'],
        'EE' => ['372', 'EUR', 'Estonia'],
        'EG' => ['20', 'EGP', 'Egypt'],
        'EH' => ['212', 'MAD', 'Western Sahara'],
        'ER' => ['291', 'ERN', 'Eritrea'],
        'ES' => ['34', 'EUR', 'Spain'],
        'ET' => ['251', 'ETB', 'Ethiopia'],
        'FI' => ['358', 'EUR', 'Finland'],
        'FJ' => ['679', 'FJD', 'Fiji'],
        'FK' => ['500', 'FKP', 'Falkland Islands'],
        'FM' => ['691', 'USD', 'Micronesia'],
        'FO' => ['298', 'DKK', 'Faroe Islands'],
        'FR' => ['33', 'EUR', 'France'],
        'GA' => ['241', 'XAF', 'Gabon'],
        'GB' => ['44', 'GBP', 'United Kingdom'],
        'GD' => ['1 473', 'XCD', 'Grenada'],
        'GE' => ['995', 'GEL', 'Georgia'],
        'GF' => ['594', 'EUR', 'French Guiana'],
        'GG' => ['44', 'GBP', 'Guernsey'],
        'GH' => ['233', 'GHS', 'Ghana'],
        'GI' => ['350', 'GIP', 'Gibraltar'],
        'GL' => ['299', 'DKK', 'Greenland'],
        'GM' => ['220', 'GMD', 'Gambia'],
        'GN' => ['224', 'GNF', 'Guinea'],
        'GP' => ['590', 'EUR', 'Guadeloupe'],
        'GQ' => ['240', 'XAF', 'Equatorial Guinea'],
        'GR' => ['30', 'EUR', 'Greece'],
        'GS' => ['500', 'GBP', 'South Georgia and the South Sandwich Islands'],
        'GT' => ['502', 'GTQ', 'Guatemala'],
        'GU' => ['1 671', 'USD', 'Guam'],
        'GW' => ['245', 'XOF', 'Guinea-Bissau'],
        'GY' => ['592', 'GYD', 'Guyana'],
        'HK' => ['852', 'HKD', 'Hong Kong'],
        'HM' => ['672', 'AUD', 'Heard and McDonald Islands'],
        'HN' => ['504', 'HNL', 'Honduras'],
        'HR' => ['385', 'EUR', 'Croatia'],
        'HT' => ['509', 'HTG', 'Haiti'],
        'HU' => ['36', 'HUF', 'Hungary'],
        'ID' => ['62', 'IDR', 'Indonesia'],
        'IE' => ['353', 'EUR', 'Ireland'],
        'IL' => ['972', 'ILS', 'Israel'],
        'IM' => ['44', 'GBP', 'Isle of Man'],
        'IN' => ['91', 'INR', 'India'],
        'IO' => ['246', 'USD', 'British Indian Ocean Territory'],
        'IQ' => ['964', 'IQD', 'Iraq'],
        'IR' => ['98', 'IRR', 'Iran'],
        'IS' => ['354', 'ISK', 'Iceland'],
        'IT' => ['39', 'EUR', 'Italy'],
        'JE' => ['44', 'GBP', 'Jersey'],
        'JM' => ['1 876', 'JMD', 'Jamaica'],
        'JO' => ['962', 'JOD', 'Jordan'],
        'JP' => ['81', 'JPY', 'Japan'],
        'KE' => ['254', 'KES', 'Kenya'],
        'KG' => ['996', 'KGS', 'Kyrgyzstan'],
        'KH' => ['855', 'KHR', 'Cambodia'],
        'KI' => ['686', 'AUD', 'Kiribati'],
        'KM' => ['269', 'KMF', 'Comoros'],
        'KN' => ['1 869', 'XCD', 'Saint Kitts and Nevis'],
        'KP' => ['850', 'KPW', 'North Korea'],
        'KR' => ['82', 'KRW', 'South Korea'],
        'KW' => ['965', 'KWD', 'Kuwait'],
        'KY' => ['1 345', 'KYD', 'Cayman Islands'],
        'KZ' => ['7', 'KZT', 'Kazakhstan'],
        'LA' => ['856', 'LAK', 'Laos'],
        'LB' => ['961', 'LBP', 'Lebanon'],
        'LC' => ['1 758', 'XCD', 'Saint Lucia'],
        'LI' => ['423', 'CHF', 'Liechtenstein'],
        'LK' => ['94', 'LKR', 'Sri Lanka'],
        'LR' => ['231', 'LRD', 'Liberia'],
        'LS' => ['266', 'LSL', 'Lesotho'],
        'LT' => ['370', 'EUR', 'Lithuania'],
        'LU' => ['352', 'EUR', 'Luxembourg'],
        'LV' => ['371', 'EUR', 'Latvia'],
        'LY' => ['218', 'LYD', 'Libya'],
        'MA' => ['212', 'MAD', 'Morocco'],
        'MC' => ['377', 'EUR', 'Monaco'],
        'MD' => ['373', 'MDL', 'Moldova'],
        'ME' => ['382', 'EUR', 'Montenegro'],
        'MF' => ['590', 'EUR', 'Saint Martin'],
        'MG' => ['261', 'MGA', 'Madagascar'],
        'MH' => ['692', 'USD', 'Marshall Islands'],
        'MK' => ['389', 'MKD', 'North Macedonia'],
        'ML' => ['223', 'XOF', 'Mali'],
        'MM' => ['95', 'MMK', 'Myanmar'],
        'MN' => ['976', 'MNT', 'Mongolia'],
        'MO' => ['853', 'MOP', 'Macao'],
        'MP' => ['1 670', 'USD', 'Northern Mariana Islands'],
        'MQ' => ['596', 'EUR', 'Martinique'],
        'MR' => ['222', 'MRU', 'Mauritania'],
        'MS' => ['1 664', 'XCD', 'Montserrat'],
        'MT' => ['356', 'EUR', 'Malta'],
        'MU' => ['230', 'MUR', 'Mauritius'],
        'MV' => ['960', 'MVR', 'Maldives'],
        'MW' => ['265', 'MWK', 'Malawi'],
        'MX' => ['52', 'MXN', 'Mexico'],
        'MY' => ['60', 'MYR', 'Malaysia'],
        'MZ' => ['258', 'MZN', 'Mozambique'],
        'NA' => ['264', 'NAD', 'Namibia'],
        'NC' => ['687', 'XPF', 'New Caledonia'],
        'NE' => ['227', 'XOF', 'Niger'],
        'NF' => ['672', 'AUD', 'Norfolk Island'],
        'NG' => ['234', 'NGN', 'Nigeria'],
        'NI' => ['505', 'NIO', 'Nicaragua'],
        'NL' => ['31', 'EUR', 'Netherlands'],
        'NO' => ['47', 'NOK', 'Norway'],
        'NP' => ['977', 'NPR', 'Nepal'],
        'NR' => ['674', 'AUD', 'Nauru'],
        'NU' => ['683', 'NZD', 'Niue'],
        'NZ' => ['64', 'NZD', 'New Zealand'],
        'OM' => ['968', 'OMR', 'Oman'],
        'PA' => ['507', 'PAB', 'Panama'],
        'PE' => ['51', 'PEN', 'Peru'],
        'PF' => ['689', 'XPF', 'French Polynesia'],
        'PG' => ['675', 'PGK', 'Papua New Guinea'],
        'PH' => ['63', 'PHP', 'Philippines'],
        'PK' => ['92', 'PKR', 'Pakistan'],
        'PL' => ['48', 'PLN', 'Poland'],
        'PM' => ['508', 'EUR', 'Saint Pierre and Miquelon'],
        'PN' => ['64', 'NZD', 'Pitcairn Islands'],
        'PR' => ['1 787', 'USD', 'Puerto Rico'],
        'PS' => ['970', 'ILS', 'Palestine'],
        'PT' => ['351', 'EUR', 'Portugal'],
        'PW' => ['680', 'USD', 'Palau'],
        'PY' => ['595', 'PYG', 'Paraguay'],
        'QA' => ['974', 'QAR', 'Qatar'],
        'RE' => ['262', 'EUR', 'Réunion'],
        'RO' => ['40', 'RON', 'Romania'],
        'RS' => ['381', 'RSD', 'Serbia'],
        'RU' => ['7', 'RUB', 'Russia'],
        'RW' => ['250', 'RWF', 'Rwanda'],
        'SA' => ['966', 'SAR', 'Saudi Arabia'],
        'SB' => ['677', 'SBD', 'Solomon Islands'],
        'SC' => ['248', 'SCR', 'Seychelles'],
        'SD' => ['249', 'SDG', 'Sudan'],
        'SE' => ['46', 'SEK', 'Sweden'],
        'SG' => ['65', 'SGD', 'Singapore'],
        'SH' => ['290', 'SHP', 'Saint Helena'],
        'SI' => ['386', 'EUR', 'Slovenia'],
        'SJ' => ['47', 'NOK', 'Svalbard and Jan Mayen'],
        'SK' => ['421', 'EUR', 'Slovakia'],
        'SL' => ['232', 'SLE', 'Sierra Leone'],
        'SM' => ['378', 'EUR', 'San Marino'],
        'SN' => ['221', 'XOF', 'Senegal'],
        'SO' => ['252', 'SOS', 'Somalia'],
        'SR' => ['597', 'SRD', 'Suriname'],
        'SS' => ['211', 'SSP', 'South Sudan'],
        'ST' => ['239', 'STN', 'São Tomé and Príncipe'],
        'SV' => ['503', 'USD', 'El Salvador'],
        'SX' => ['1 721', 'XCG', 'Sint Maarten'],
        'SY' => ['963', 'SYP', 'Syria'],
        'SZ' => ['268', 'SZL', 'Eswatini'],
        'TC' => ['1 649', 'USD', 'Turks and Caicos Islands'],
        'TD' => ['235', 'XAF', 'Chad'],
        'TF' => ['262', 'EUR', 'French Southern Territories'],
        'TG' => ['228', 'XOF', 'Togo'],
        'TH' => ['66', 'THB', 'Thailand'],
        'TJ' => ['992', 'TJS', 'Tajikistan'],
        'TK' => ['690', 'NZD', 'Tokelau'],
        'TL' => ['670', 'USD', 'Timor-Leste'],
        'TM' => ['993', 'TMT', 'Turkmenistan'],
        'TN' => ['216', 'TND', 'Tunisia'],
        'TO' => ['676', 'TOP', 'Tonga'],
        'TR' => ['90', 'TRY', 'Türkiye'],
        'TT' => ['1 868', 'TTD', 'Trinidad and Tobago'],
        'TV' => ['688', 'AUD', 'Tuvalu'],
        'TW' => ['886', 'TWD', 'Taiwan'],
        'TZ' => ['255', 'TZS', 'Tanzania'],
        'UA' => ['380', 'UAH', 'Ukraine'],
        'UG' => ['256', 'UGX', 'Uganda'],
        'UM' => ['1', 'USD', 'U.S. Outlying Islands'],
        'US' => ['1', 'USD', 'United States'],
        'UY' => ['598', 'UYU', 'Uruguay'],
        'UZ' => ['998', 'UZS', 'Uzbekistan'],
        'VA' => ['39', 'EUR', 'Vatican City'],
        'VC' => ['1 784', 'XCD', 'Saint Vincent and the Grenadines'],
        'VE' => ['58', 'VES', 'Venezuela'],
        'VG' => ['1 284', 'USD', 'British Virgin Islands'],
        'VI' => ['1 340', 'USD', 'U.S. Virgin Islands'],
        'VN' => ['84', 'VND', 'Vietnam'],
        'VU' => ['678', 'VUV', 'Vanuatu'],
        'WF' => ['681', 'XPF', 'Wallis and Futuna'],
        'WS' => ['685', 'WST', 'Samoa'],
        'XK' => ['383', 'EUR', 'Kosovo'],
        'YE' => ['967', 'YER', 'Yemen'],
        'YT' => ['262', 'EUR', 'Mayotte'],
        'ZA' => ['27', 'ZAR', 'South Africa'],
        'ZM' => ['260', 'ZMW', 'Zambia'],
        'ZW' => ['263', 'ZWG', 'Zimbabwe'],
    ];

    /** Other names people write in files from other books, folded (lower case, letters and digits only). */
    private const OTHER_NAMES = [
        'uk' => 'GB', 'greatbritain' => 'GB', 'england' => 'GB', 'usa' => 'US', 'unitedstatesofamerica' => 'US', 'uae' => 'AE',
        'ivorycoast' => 'CI', 'turkey' => 'TR', 'czechrepublic' => 'CZ', 'swaziland' => 'SZ', 'burma' => 'MM', 'drc' => 'CD',
        'drcongo' => 'CD', 'democraticrepublicofthecongo' => 'CD', 'republicofthecongo' => 'CG', 'congo' => 'CG',
        'caboverde' => 'CV', 'eastimor' => 'TL', 'holland' => 'NL', 'vatican' => 'VA', 'macau' => 'MO', 'korea' => 'KR',
        'macedonia' => 'MK', 'russianfederation' => 'RU',
    ];

    /** @return list<string> */
    public static function codes(): array
    {
        return array_keys(self::DATA);
    }

    public static function isCountry(?string $code): bool
    {
        return $code !== null && isset(self::DATA[strtoupper(trim($code))]);
    }

    /** The calling code without the "+" ("251", "1 268"), or null. */
    public static function dial(?string $code): ?string
    {
        return $code === null ? null : (self::DATA[strtoupper(trim($code))][0] ?? null);
    }

    /** The code of a country written by its code or its name ("ke", "Kenya", "United Kingdom", "UK"), or null. */
    public static function find(?string $text): ?string
    {
        $t = trim((string) $text);
        if ($t === '') {
            return null;
        }
        if (strlen($t) === 2 && self::isCountry($t)) {
            return strtoupper($t);
        }
        $want = self::fold($t);
        foreach (self::DATA as $code => $row) {
            if (self::fold($row[2]) === $want) {
                return $code;
            }
        }

        return self::OTHER_NAMES[$want] ?? null;
    }

    /** Lower case, accents dropped, letters and digits only: "Côte d'Ivoire" -> "cotedivoire". */
    private static function fold(string $s): string
    {
        $plain = function_exists('iconv') ? (iconv('UTF-8', 'ASCII//TRANSLIT//IGNORE', $s) ?: $s) : $s;

        return preg_replace('/[^a-z0-9]+/', '', strtolower($plain)) ?? '';
    }
}
